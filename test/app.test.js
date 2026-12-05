'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const { buildApp } = require('./helpers');

async function statuses(app, count, headers = {}) {
  const out = [];
  for (let i = 0; i < count; i += 1) out.push((await request(app).get('/api/data').set(headers)).status);
  return out;
}

const tokenFor = async (app, tier) => (await request(app).post('/token').send({ tier })).body.token;

describe('rate limiting', () => {
  it('blocks anonymous clients after 5 requests and says when to retry', async () => {
    const { app } = buildApp();
    assert.deepEqual(await statuses(app, 6), [200, 200, 200, 200, 200, 429]);
    const res = await request(app).get('/api/data');
    assert.equal(res.headers['ratelimit-limit'], '5');
    assert.equal(res.headers['ratelimit-remaining'], '0');
    assert.ok(Number(res.headers['retry-after']) >= 1);
  });

  it('gives premium tokens their own, larger quota', async () => {
    const { app } = buildApp();
    await statuses(app, 6);
    const token = await tokenFor(app, 'premium');
    const res = await request(app).get('/api/data').set('Authorization', `Bearer ${token}`);
    assert.equal(res.status, 200);
    assert.equal(res.headers['ratelimit-remaining'], '99');
  });

  it('limits token issuing per client IP, not globally', async () => {
    const { app, redis } = buildApp({ TRUST_PROXY: '1' });
    for (const ip of ['1.1.1.1', '2.2.2.2']) {
      await request(app).post('/token').set('X-Forwarded-For', ip).send({ tier: 'premium' });
    }
    assert.deepEqual(redis.calls, ['rl:token:anonymous:ip:1.1.1.1', 'rl:token:anonymous:ip:2.2.2.2']);
    const { text } = await request(app).get('/metrics');
    assert.doesNotMatch(text, /tier="undefined"/);
  });

  it('ignores a spoofed X-Forwarded-For when no proxy is trusted', async () => {
    const { app, redis } = buildApp();
    await statuses(app, 1, { 'X-Forwarded-For': '1.2.3.4' });
    assert.doesNotMatch(redis.calls.at(-1), /1\.2\.3\.4/);
  });

  it('keys by the forwarded client IP behind a trusted proxy', async () => {
    const { app, redis } = buildApp({ TRUST_PROXY: '1' });
    await statuses(app, 1, { 'X-Forwarded-For': '1.2.3.4' });
    assert.equal(redis.calls.at(-1), 'rl:api:anonymous:ip:1.2.3.4');
  });
});

describe('authentication', () => {
  for (const tier of ['constructor', '__proto__', 'toString']) {
    it(`treats a signed token with tier "${tier}" as anonymous`, async () => {
      const { app, config } = buildApp();
      const token = jwt.sign({ tier }, config.jwtSecret);
      const auth = { Authorization: `Bearer ${token}` };
      assert.deepEqual(await statuses(app, 6, auth), [200, 200, 200, 200, 200, 429]);
    });
  }

  it('rejects a token signed with the wrong secret', async () => {
    const { app } = buildApp();
    const token = jwt.sign({ tier: 'premium' }, 'nexus-secret-key');
    const res = await request(app).get('/api/data').set('Authorization', `Bearer ${token}`);
    assert.equal(res.status, 401);
  });

  it('does not issue tokens to the public outside demo mode', async () => {
    const { app } = buildApp({ DEMO_MODE: 'false' });
    assert.equal((await request(app).post('/token').send({ tier: 'premium' })).status, 403);
    assert.equal((await request(app).get('/stats')).status, 404);
  });

  it('can publish stats without opening token issuing', async () => {
    const { app } = buildApp({ DEMO_MODE: 'false', PUBLIC_STATS: 'true' });
    assert.equal((await request(app).get('/stats')).status, 200);
    assert.equal((await request(app).post('/token').send({ tier: 'premium' })).status, 403);
  });

  it('issues tokens to an admin', async () => {
    const key = 'a-long-admin-key-for-tests';
    const { app } = buildApp({ DEMO_MODE: 'false', ADMIN_API_KEY: key });
    const res = await request(app)
      .post('/token')
      .set('X-Admin-Key', key)
      .send({ tier: 'premium', subject: 'customer-1' });
    assert.equal(res.status, 200);
    assert.equal(jwt.decode(res.body.token).sub, 'customer-1');
  });

  it('answers 400, not 500, when the body is missing or invalid', async () => {
    const { app } = buildApp();
    for (const req of [
      request(app).post('/token'),
      request(app).post('/token').send({ tier: 'gold' }),
      request(app).post('/token').set('Content-Type', 'application/json').send('{broken'),
    ]) {
      const res = await req;
      assert.equal(res.status, 400);
      assert.doesNotMatch(res.text, /node_modules|\bat /);
    }
  });
});

describe('Redis outage', () => {
  it('keeps limiting locally, then returns to Redis after recovery', async () => {
    const { app, redis } = buildApp({ BREAKER_RECOVERY_MS: '20' });
    redis.down = true;
    assert.deepEqual(await statuses(app, 6), [200, 200, 200, 200, 200, 429]);

    redis.down = false;
    await new Promise((resolve) => setTimeout(resolve, 30));
    await statuses(app, 1);
    assert.equal(redis.calls.length, 1);
    assert.equal((await request(app).get('/health')).body.circuit, 'CLOSED');
  });

  it('divides the local limit across the cluster', async () => {
    const { app, redis } = buildApp({ CLUSTER_SIZE: '3' });
    redis.down = true;
    assert.deepEqual(await statuses(app, 2), [200, 429]);
  });

  it('supports fail-open and fail-closed', async () => {
    for (const [mode, expected] of [['open', 200], ['closed', 503]]) {
      const { app, redis } = buildApp({ FAILURE_MODE: mode });
      redis.down = true;
      assert.deepEqual(await statuses(app, 7), Array(7).fill(expected));
    }
  });
});

describe('observability', () => {
  it('records whole-request latency in seconds', async () => {
    const { app } = buildApp();
    await statuses(app, 1);
    const { text } = await request(app).get('/metrics');
    assert.match(text, /http_request_duration_seconds_count\{method="GET",route="\/api\/data",status_code="200"\} 1/);
    assert.match(text, /ratelimit_decisions_total\{tier="anonymous",outcome="allowed",source="redis"\} 1/);
  });

  it('reports totals for the dashboard', async () => {
    const { app } = buildApp();
    await statuses(app, 7);
    const { body } = await request(app).get('/stats');
    assert.equal(body.allowed, 5);
    assert.equal(body.blocked, 2);
  });
});

describe('gateway mode', () => {
  it('forwards allowed requests upstream without leaking the token', async (t) => {
    const seen = [];
    const upstream = http.createServer((req, res) => {
      seen.push({ url: req.url, auth: req.headers.authorization });
      res.end('from upstream');
    });
    await new Promise((resolve) => upstream.listen(0, '127.0.0.1', resolve));
    t.after(() => upstream.close());

    const { app } = buildApp({ UPSTREAM_URL: `http://127.0.0.1:${upstream.address().port}` });
    const token = await tokenFor(app, 'premium');
    const res = await request(app).get('/proxy/orders?id=1').set('Authorization', `Bearer ${token}`);

    assert.equal(res.text, 'from upstream');
    assert.deepEqual(seen, [{ url: '/orders?id=1', auth: undefined }]);
  });
});
