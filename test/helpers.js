'use strict';

const pino = require('pino');
const { createApp } = require('../src/app');
const { loadConfig } = require('../src/config');
const { gcra } = require('../src/limiter/gcra');

const silent = pino({ level: 'silent' });

/** In-memory stand-in for the ioredis client, with a switch to simulate outages. */
function fakeRedis() {
  const tats = new Map();
  return {
    status: 'ready',
    down: false,
    calls: [],
    async gcra(key, limit, windowMs) {
      if (this.down) throw new Error('Connection is closed.');
      this.calls.push(key);
      const { tat, result } = gcra(tats.get(key), Date.now(), limit, windowMs);
      tats.set(key, tat);
      return result;
    },
  };
}

function buildApp(env = {}, redis = fakeRedis()) {
  const config = loadConfig({ DEMO_MODE: 'true', ...env });
  return { app: createApp({ config, redis, logger: silent }), redis, config };
}

module.exports = { buildApp, fakeRedis, silent };
