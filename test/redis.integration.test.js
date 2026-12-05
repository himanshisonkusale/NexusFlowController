'use strict';

// Runs against a real Redis. Set TEST_REDIS_URL (CI does); otherwise skipped.
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const { createRedis } = require('../src/redis');
const { loadConfig } = require('../src/config');
const { silent } = require('./helpers');

const url = process.env.TEST_REDIS_URL;
const connect = async (redisUrl) => {
  const redis = createRedis(loadConfig({ REDIS_URL: redisUrl }).redis, silent);
  if (redis.status !== 'ready') await once(redis, 'ready');
  return redis;
};

describe('with a real Redis', { skip: url ? false : 'TEST_REDIS_URL not set', timeout: 20_000 }, () => {
  let redis;
  before(async () => {
    redis = await connect(url);
  });
  after(() => redis?.disconnect());

  it('admits exactly `limit` requests under concurrency across connections', async () => {
    const others = await Promise.all([connect(url), connect(url)]);
    const clients = [redis, ...others];
    const key = `test:${randomUUID()}`;
    const results = await Promise.all(
      Array.from({ length: 300 }, (_, i) => clients[i % 3].gcra(key, 50, 3_600_000)),
    );
    others.forEach((c) => c.disconnect());
    assert.equal(results.filter(([allowed]) => allowed === 1).length, 50);
  });

  it('expires idle keys', async () => {
    const key = `test:${randomUUID()}`;
    await redis.gcra(key, 5, 60_000);
    const ttl = await redis.pttl(key);
    assert.ok(ttl > 0 && ttl <= 12_000, `unexpected ttl ${ttl}`);
  });

  it('reconnects after the connection drops', async (t) => {
    const target = new URL(url);
    const sockets = new Set();
    const proxy = net.createServer((client) => {
      const server = net.connect(Number(target.port || 6379), target.hostname);
      for (const [a, b] of [[client, server], [server, client]]) {
        sockets.add(a);
        a.on('error', () => {});
        a.on('close', () => b.destroy());
        a.pipe(b);
      }
    });
    const listen = (port) => new Promise((resolve) => proxy.listen(port, '127.0.0.1', resolve));
    await listen(0);
    const { port } = proxy.address();

    const viaProxy = new URL(url);
    viaProxy.hostname = '127.0.0.1';
    viaProxy.port = String(port);
    const client = await connect(viaProxy.toString());
    t.after(() => {
      client.disconnect();
      sockets.forEach((s) => s.destroy());
      proxy.close();
    });

    const closed = once(client, 'close');
    proxy.close();
    sockets.forEach((s) => s.destroy());
    await closed;
    await assert.rejects(client.gcra('test:down', 5, 1000));

    const ready = once(client, 'ready');
    await listen(port);
    await ready;
    const [allowed] = await client.gcra(`test:${randomUUID()}`, 5, 1000);
    assert.equal(allowed, 1);
  });
});
