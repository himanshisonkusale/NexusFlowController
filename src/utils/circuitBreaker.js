'use strict';

const STATES = Object.freeze({ CLOSED: 'CLOSED', OPEN: 'OPEN', HALF_OPEN: 'HALF_OPEN' });

class CircuitOpenError extends Error {
  constructor() {
    super('Circuit is open');
    this.name = 'CircuitOpenError';
  }
}

class CircuitBreaker {
  constructor({
    failureThreshold = 3,
    recoveryTimeoutMs = 5000,
    isFailure = () => true,
    onStateChange = () => {},
    now = Date.now,
  } = {}) {
    Object.assign(this, { failureThreshold, recoveryTimeoutMs, isFailure, onStateChange, now });
    this.state = STATES.CLOSED;
    this.failureCount = 0;
    this.openedAt = 0;
    this.probeInFlight = false;
  }

  async execute(operation) {
    if (this.state === STATES.OPEN) {
      if (this.now() - this.openedAt < this.recoveryTimeoutMs) throw new CircuitOpenError();
      this.transition(STATES.HALF_OPEN);
    }

    // While half-open, exactly one request tests the dependency.
    const isProbe = this.state === STATES.HALF_OPEN;
    if (isProbe) {
      if (this.probeInFlight) throw new CircuitOpenError();
      this.probeInFlight = true;
    }

    try {
      const value = await operation();
      this.onSuccess();
      return value;
    } catch (err) {
      // An error that proves the dependency answered (e.g. a bad argument) is not an outage.
      if (this.isFailure(err)) this.onFailure();
      else this.onSuccess();
      throw err;
    } finally {
      if (isProbe) this.probeInFlight = false;
    }
  }

  onSuccess() {
    this.failureCount = 0;
    this.transition(STATES.CLOSED);
  }

  onFailure() {
    this.failureCount += 1;
    if (this.state === STATES.HALF_OPEN || this.failureCount >= this.failureThreshold) {
      this.openedAt = this.now();
      this.transition(STATES.OPEN);
    }
  }

  transition(next) {
    if (next === this.state) return;
    const previous = this.state;
    this.state = next;
    this.onStateChange(next, previous);
  }
}

module.exports = { CircuitBreaker, CircuitOpenError, STATES };
