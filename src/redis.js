'use strict';

const Redis = require('ioredis');
const { GCRA_LUA } = require('./limiter/gcra');

function createRedis(config, logger) {
  const options = {
    // Fail fast instead of queueing requests while Redis is away...
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    connectTimeout: 1000,
    commandTimeout: config.commandTimeoutMs,
    // ...but never stop trying to reconnect.
    retryStrategy: (attempt) => Math.min(attempt * 200, 2000),
  };

  const redis = config.url
    ? new Redis(config.url, options)
    : new Redis({ ...options, host: config.host, port: config.port, password: config.password });

  // defineCommand sends the script once and then calls it by hash (EVALSHA).
  redis.defineCommand('gcra', { numberOfKeys: 1, lua: GCRA_LUA });

  // Log changes only; ioredis emits an error on every reconnect attempt.
  let healthy = null;
  redis.on('ready', () => {
    healthy = true;
    logger.info('Redis ready');
  });
  redis.on('error', (err) => {
    if (healthy !== false) logger.error({ err: err.message }, 'Redis unavailable');
    healthy = false;
  });

  return redis;
}

/** True for errors that mean Redis cannot serve requests, as opposed to a bad command. */
function isRedisOutage(err) {
  if (err?.name !== 'ReplyError') return true;
  return /^(OOM|READONLY|LOADING|NOAUTH|WRONGPASS|MASTERDOWN|BUSY)/.test(err.message);
}

module.exports = { createRedis, isRedisOutage };
