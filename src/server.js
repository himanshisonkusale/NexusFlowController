'use strict';

const pino = require('pino');
const { loadConfig } = require('./config');
const { createRedis } = require('./redis');
const { createApp } = require('./app');

const config = loadConfig();
const logger = pino({ level: config.logLevel, base: { node: config.nodeName } });
const redis = createRedis(config.redis, logger);
const state = { shuttingDown: false };
const app = createApp({ config, redis, logger, state });

if (config.demoMode) logger.warn('DEMO_MODE is on: anyone can mint tokens for any tier');

const server = app.listen(config.port, (err) => {
  if (err) {
    logger.fatal({ err }, 'Could not start server');
    process.exit(1);
  }
  logger.info({ port: config.port }, 'Server listening');
});

/** Stop accepting connections, let in-flight requests finish, then close Redis. */
function shutdown(signal) {
  if (state.shuttingDown) return;
  state.shuttingDown = true;
  logger.info({ signal }, 'Shutting down');

  setTimeout(() => {
    logger.error('Shutdown timed out');
    process.exit(1);
  }, config.shutdownTimeoutMs).unref();

  server.close(async () => {
    await redis.quit().catch(() => redis.disconnect());
    process.exit(0);
  });
  server.closeIdleConnections();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
