'use strict';

const crypto = require('node:crypto');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const pinoHttp = require('pino-http');
const { createProxyMiddleware } = require('http-proxy-middleware');

const { authenticate } = require('./middleware/authenticate');
const { createRateLimiter } = require('./middleware/rateLimiter');
const { createLocalLimiter } = require('./limiter/localLimiter');
const { CircuitBreaker } = require('./utils/circuitBreaker');
const { createMetrics } = require('./utils/metrics');
const { isTier, TIERS } = require('./utils/tierConfig');
const { isRedisOutage } = require('./redis');

const QUIET_PATHS = ['/health', '/health/live', '/health/ready', '/metrics', '/stats'];
const TOKEN_POLICY = { limit: 20, windowMs: 60_000 };

function safeEqual(a, b) {
  const digest = (s) => crypto.createHash('sha256').update(String(s)).digest();
  return crypto.timingSafeEqual(digest(a), digest(b));
}

/** Builds the Express app without opening a port, so tests can drive it directly. */
function createApp({ config, redis, logger, state = { shuttingDown: false } }) {
  const breaker = new CircuitBreaker({
    ...config.breaker,
    isFailure: isRedisOutage,
    onStateChange: (to, from) => logger.warn({ from, to }, 'Circuit breaker state changed'),
  });
  const metrics = createMetrics({ redis, breaker });
  const local = createLocalLimiter({ divisor: config.clusterSize });
  const rateLimit = createRateLimiter({ redis, breaker, local, metrics, logger });

  const app = express();
  app.set('trust proxy', config.trustProxy);

  app.use(
    pinoHttp({
      logger,
      genReqId: (req, res) => {
        const incoming = req.headers['x-request-id'];
        const id = /^[\w-]{1,64}$/.test(incoming ?? '') ? incoming : crypto.randomUUID();
        res.setHeader('X-Request-Id', id);
        return id;
      },
      autoLogging: { ignore: (req) => QUIET_PATHS.includes(req.url) },
      redact: ['req.headers.authorization', 'req.headers.cookie', 'req.headers["x-admin-key"]'],
    }),
  );
  app.use(metrics.httpMetrics);
  app.use(helmet());
  if (config.corsOrigins.length) app.use(cors({ origin: config.corsOrigins }));

  const health = () => ({
    node: config.nodeName,
    uptime: process.uptime(),
    redis: redis.status === 'ready' ? 'up' : 'down',
    circuit: breaker.state,
    timestamp: new Date().toISOString(),
  });

  // Liveness: the process runs. Readiness: send it traffic. A Redis outage does
  // not make a node unready, because the fallback limiter keeps it serving.
  app.get(['/health', '/health/live'], (req, res) => res.json({ status: 'UP', ...health() }));
  app.get('/health/ready', (req, res) => {
    if (state.shuttingDown) return res.status(503).json({ status: 'DRAINING', ...health() });
    const status = redis.status === 'ready' ? 'UP' : 'DEGRADED';
    return res.json({ status, ...health() });
  });

  app.get('/metrics', async (req, res) => {
    res.set('Content-Type', metrics.register.contentType);
    res.end(await metrics.register.metrics());
  });

  if (config.publicStats) {
    app.get('/stats', async (req, res) => {
      res.json({ status: 'UP', ...health(), ...(await metrics.totals()) });
    });
  }

  app.post(
    '/token',
    rateLimit({ scope: 'token', policy: TOKEN_POLICY }),
    express.json({ limit: '1kb' }),
    (req, res) => {
      const isAdmin =
        Boolean(config.adminApiKey) && safeEqual(req.get('x-admin-key') ?? '', config.adminApiKey);
      if (!isAdmin && !config.demoMode) {
        return res.status(403).json({ error: 'forbidden', message: 'A valid admin key is required' });
      }

      const { tier, subject } = req.body ?? {};
      if (!isTier(tier)) {
        return res.status(400).json({
          error: 'invalid_request',
          message: `"tier" must be one of: ${Object.keys(TIERS).join(', ')}`,
        });
      }
      if (subject !== undefined && !/^[\w.@-]{1,64}$/.test(subject)) {
        return res.status(400).json({ error: 'invalid_request', message: 'Invalid "subject"' });
      }

      // Only an admin may choose the subject; otherwise anyone could drain another account's quota.
      const sub = isAdmin && subject ? subject : crypto.randomUUID();
      const token = jwt.sign({ tier }, config.jwtSecret, {
        algorithm: 'HS256',
        expiresIn: '1h',
        subject: sub,
      });
      return res.json({ token, tier, expiresInSeconds: 3600 });
    },
  );

  const auth = authenticate(config.jwtSecret);

  app.get('/api/data', auth, rateLimit({ scope: 'api', failureMode: config.failureMode }), (req, res) => {
    res.json({ message: 'Request successful!', node: config.nodeName });
  });

  // Gateway mode: rate limit, then forward /proxy/* to the protected service.
  if (config.upstreamUrl) {
    app.use(
      '/proxy',
      (req, res, next) => {
        req.metricsRoute = '/proxy';
        next();
      },
      auth,
      rateLimit({ scope: 'proxy', failureMode: config.failureMode }),
      createProxyMiddleware({
        target: config.upstreamUrl,
        changeOrigin: true,
        xfwd: true,
        proxyTimeout: 5000,
        on: {
          proxyReq: (proxyReq) => proxyReq.removeHeader('authorization'),
          error: (err, req, res) => {
            logger.error({ err: err.message }, 'Upstream request failed');
            if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'bad_gateway' }));
          },
        },
      }),
    );
  }

  app.use((req, res) => res.status(404).json({ error: 'not_found' }));

  // Final error handler: log details, never send stack traces to clients.
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const status = err.status >= 400 && err.status < 500 ? err.status : 500;
    if (status === 500) logger.error({ err }, 'Unhandled error');
    return res.status(status).json({ error: status === 500 ? 'internal_error' : 'invalid_request' });
  });

  return app;
}

module.exports = { createApp };
