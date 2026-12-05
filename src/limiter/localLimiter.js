'use strict';

const { gcra } = require('./gcra');

/** In-memory GCRA used while Redis is unavailable. Memory is capped at maxKeys. */
function createLocalLimiter({ divisor = 1, maxKeys = 10_000, now = Date.now } = {}) {
  const tats = new Map();

  return {
    consume(key, { limit, windowMs }) {
      const localLimit = Math.max(1, Math.floor(limit / divisor));
      const { tat, result } = gcra(tats.get(key), now(), localLimit, windowMs);

      // Re-insert so that Map order tracks recency, then evict the oldest.
      tats.delete(key);
      if (tat !== undefined) tats.set(key, tat);
      if (tats.size > maxKeys) tats.delete(tats.keys().next().value);

      return { result, limit: localLimit };
    },
    size: () => tats.size,
  };
}

module.exports = { createLocalLimiter };
