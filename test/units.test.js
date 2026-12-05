'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { gcra } = require('../src/limiter/gcra');
const { createLocalLimiter } = require('../src/limiter/localLimiter');
const { CircuitBreaker, CircuitOpenError } = require('../src/utils/circuitBreaker');
const { isRedisOutage } = require('../src/redis');
const { loadConfig } = require('../src/config');

describe('gcra', () => {
  const run = (times, limit = 5, windowMs = 60_000) => {
    let tat;
    return times.map((now) => {
      const out = gcra(tat, now, limit, windowMs);
      tat = out.tat;
      return out.result[0];
    });
  };

  it('allows a burst of exactly `limit`', () => {
    assert.deepEqual(run([0, 0, 0, 0, 0, 0]), [1, 1, 1, 1, 1, 0]);
  });

  it('refills one request per interval', () => {
    assert.deepEqual(run([0, 0, 0, 0, 0, 11_999, 12_000, 12_000]), [1, 1, 1, 1, 1, 0, 1, 0]);
  });

  it('has no fixed-window boundary burst', () => {
    const nearBoundary = [...Array(5).fill(59_999), ...Array(5).fill(60_001)];
    assert.equal(run(nearBoundary).filter(Boolean).length, 5);
  });
});

describe('local limiter', () => {
  it('caps memory by evicting the oldest key', () => {
    const local = createLocalLimiter({ maxKeys: 2 });
    for (const key of ['a', 'b', 'c']) local.consume(key, { limit: 5, windowMs: 1000 });
    assert.equal(local.size(), 2);
  });
});

describe('circuit breaker', () => {
  const fail = () => Promise.reject(new Error('timeout'));
  const ok = () => Promise.resolve('ok');

  function setup() {
    const clock = { t: 0 };
    const changes = [];
    const breaker = new CircuitBreaker({
      failureThreshold: 2,
      recoveryTimeoutMs: 100,
      isFailure: isRedisOutage,
      now: () => clock.t,
      onStateChange: (to) => changes.push(to),
    });
    return { breaker, clock, changes };
  }

  it('opens after the threshold and short-circuits', async () => {
    const { breaker } = setup();
    await assert.rejects(breaker.execute(fail));
    await assert.rejects(breaker.execute(fail));
    await assert.rejects(breaker.execute(ok), CircuitOpenError);
  });

  it('lets a single probe through when half-open', async () => {
    const { breaker, clock } = setup();
    await assert.rejects(breaker.execute(fail));
    await assert.rejects(breaker.execute(fail));
    clock.t = 100;

    let release;
    const probe = breaker.execute(() => new Promise((resolve) => (release = resolve)));
    await assert.rejects(breaker.execute(ok), CircuitOpenError);
    release();
    await probe;
    assert.equal(breaker.state, 'CLOSED');
  });

  it('reopens when the probe fails', async () => {
    const { breaker, clock } = setup();
    await assert.rejects(breaker.execute(fail));
    await assert.rejects(breaker.execute(fail));
    clock.t = 100;
    await assert.rejects(breaker.execute(fail));
    assert.equal(breaker.state, 'OPEN');
  });

  it('reports transitions only, not every success', async () => {
    const { breaker, changes } = setup();
    for (let i = 0; i < 5; i += 1) await breaker.execute(ok);
    assert.deepEqual(changes, []);
  });

  it('does not open on script or argument errors', async () => {
    const { breaker } = setup();
    const scriptError = Object.assign(new Error('ERR bad argument'), { name: 'ReplyError' });
    for (let i = 0; i < 5; i += 1) await assert.rejects(breaker.execute(() => Promise.reject(scriptError)));
    assert.equal(breaker.state, 'CLOSED');
  });
});

describe('config', () => {
  it('refuses to start in production without a strong secret', () => {
    assert.throws(() => loadConfig({ NODE_ENV: 'production' }), /JWT_SECRET/);
    assert.throws(() => loadConfig({ NODE_ENV: 'production', JWT_SECRET: 'short' }), /JWT_SECRET/);
  });

  it('rejects invalid values', () => {
    assert.throws(() => loadConfig({ PORT: 'abc' }), /PORT/);
    assert.throws(() => loadConfig({ FAILURE_MODE: 'maybe' }), /FAILURE_MODE/);
  });
});
