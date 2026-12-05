'use strict';

const TIERS = Object.freeze({
  anonymous: Object.freeze({ limit: 5, windowMs: 60_000 }),
  premium: Object.freeze({ limit: 100, windowMs: 60_000 }),
});

/** Own-property check: names like "constructor" or "__proto__" are not tiers. */
const isTier = (name) => typeof name === 'string' && Object.hasOwn(TIERS, name);

module.exports = { TIERS, isTier };
