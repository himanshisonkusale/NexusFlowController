'use strict';

const client = require('prom-client');

const OUTCOMES = ['allowed', 'blocked'];

/** One registry per app instance, so tests do not share counters. */
function createMetrics({ redis, breaker }) {
  const register = new client.Registry();
  client.collectDefaultMetrics({ register });

  const requestDuration = new client.Histogram({
    name: 'http_request_duration_seconds',
    help: 'Total request duration in seconds',
    labelNames: ['method', 'route', 'status_code'],
    buckets: [0.001, 0.0025, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5],
    registers: [register],
  });

  const decisions = new client.Counter({
    name: 'ratelimit_decisions_total',
    help: 'Rate limit decisions',
    labelNames: ['tier', 'outcome', 'source'],
    registers: [register],
  });

  new client.Gauge({
    name: 'redis_up',
    help: '1 when the Redis connection is ready',
    registers: [register],
    collect() {
      this.set(redis.status === 'ready' ? 1 : 0);
    },
  });

  new client.Gauge({
    name: 'circuit_breaker_open',
    help: '1 when the Redis circuit breaker is not closed',
    registers: [register],
    collect() {
      this.set(breaker.state === 'CLOSED' ? 0 : 1);
    },
  });

  async function totals() {
    const { values } = await decisions.get();
    const sums = Object.fromEntries(OUTCOMES.map((o) => [o, 0]));
    for (const { labels, value } of values) sums[labels.outcome] += value;
    return sums;
  }

  function httpMetrics(req, res, next) {
    const end = requestDuration.startTimer();
    res.on('finish', () => {
      // Use the matched route pattern, never the raw URL, to keep label cardinality bounded.
      const route = req.route?.path ?? req.metricsRoute ?? 'unmatched';
      end({ method: req.method, route, status_code: res.statusCode });
    });
    next();
  }

  return { register, decisions, httpMetrics, totals };
}

module.exports = { createMetrics };
