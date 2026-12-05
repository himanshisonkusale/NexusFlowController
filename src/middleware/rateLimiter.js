'use strict';

const { TIERS } = require('../utils/tierConfig');
const { CircuitOpenError } = require('../utils/circuitBreaker');

const seconds = (ms) => Math.ceil(ms / 1000);

/**
 * failureMode decides what happens while Redis is unavailable:
 *   local  - enforce an approximate limit in this process (default)
 *   open   - let everything through
 *   closed - reject with 503
 */
function createRateLimiter({ redis, breaker, local, metrics, logger }) {
  return function rateLimit({ scope, failureMode = 'local', policy }) {
    return async (req, res, next) => {
      const { tier, id } = req.identity ?? { tier: 'anonymous', id: `ip:${req.ip}` };
      const rule = policy ?? TIERS[tier];
      const key = `rl:${scope}:${tier}:${id}`;

      let decision;
      let source = 'redis';
      let limit = rule.limit;

      try {
        decision = await breaker.execute(() => redis.gcra(key, rule.limit, rule.windowMs));
      } catch (err) {
        if (!(err instanceof CircuitOpenError)) {
          logger.debug({ err: err.message }, 'Rate limit check failed');
        }

        if (failureMode === 'closed') {
          metrics.decisions.inc({ tier, outcome: 'blocked', source: 'fail_closed' });
          res.set('Retry-After', '5');
          return res.status(503).json({ error: 'rate_limiter_unavailable' });
        }
        if (failureMode === 'open') {
          metrics.decisions.inc({ tier, outcome: 'allowed', source: 'fail_open' });
          return next();
        }
        ({ result: decision, limit } = local.consume(key, rule));
        source = 'local';
      }

      const [allowed, remaining, retryAfterMs, resetMs] = decision;
      metrics.decisions.inc({ tier, outcome: allowed ? 'allowed' : 'blocked', source });
      res.set({
        'RateLimit-Limit': String(limit),
        'RateLimit-Remaining': String(remaining),
        'RateLimit-Reset': String(seconds(resetMs)),
      });

      if (allowed) return next();

      res.set('Retry-After', String(seconds(retryAfterMs)));
      return res.status(429).json({
        error: 'too_many_requests',
        message: 'Too Many Requests',
        tier,
        retryAfterSeconds: seconds(retryAfterMs),
      });
    };
  };
}

module.exports = { createRateLimiter };
