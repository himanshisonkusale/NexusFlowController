'use strict';

const jwt = require('jsonwebtoken');
const { isTier } = require('../utils/tierConfig');

/**
 * Sets req.client = { tier, id }. No Authorization header means anonymous,
 * identified by IP. A header that does not verify is rejected with 401.
 */
function authenticate(jwtSecret) {
  return (req, res, next) => {
    const header = req.headers.authorization;
    if (!header) {
      req.client = { tier: 'anonymous', id: `ip:${req.ip}` };
      return next();
    }

    const [scheme, token] = header.split(' ');
    try {
      if (scheme !== 'Bearer' || !token) throw new Error('malformed header');
      const claims = jwt.verify(token, jwtSecret, { algorithms: ['HS256'] });
      const known = isTier(claims.tier);
      req.client = {
        tier: known ? claims.tier : 'anonymous',
        // Authenticated clients are limited per account, not per IP.
        id: known && claims.sub ? `sub:${claims.sub}` : `ip:${req.ip}`,
      };
      return next();
    } catch {
      return res.status(401).json({ error: 'invalid_token', message: 'Invalid or expired token' });
    }
  };
}

module.exports = { authenticate };
