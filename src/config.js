'use strict';

const DEV_SECRET = 'dev-only-secret-do-not-use-in-production';
const FAILURE_MODES = ['local', 'open', 'closed'];

function int(env, name, fallback, min = 0) {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min) {
    throw new Error(`${name} must be an integer >= ${min}, got "${raw}"`);
  }
  return value;
}

function oneOf(env, name, allowed, fallback) {
  const value = env[name] || fallback;
  if (!allowed.includes(value)) {
    throw new Error(`${name} must be one of ${allowed.join(', ')}, got "${value}"`);
  }
  return value;
}

/** Reads and validates all settings once, so a bad deployment fails at startup. */
function loadConfig(env = process.env) {
  const isProduction = env.NODE_ENV === 'production';

  const jwtSecret = env.JWT_SECRET || (isProduction ? '' : DEV_SECRET);
  if (isProduction && (jwtSecret.length < 32 || jwtSecret === DEV_SECRET)) {
    throw new Error('JWT_SECRET must be set to at least 32 characters in production');
  }

  const adminApiKey = env.ADMIN_API_KEY || '';
  if (adminApiKey && adminApiKey.length < 16) {
    throw new Error('ADMIN_API_KEY must be at least 16 characters');
  }

  return {
    port: int(env, 'PORT', 8080),
    nodeName: env.NODE_NAME || env.HOSTNAME || 'local',
    logLevel: env.LOG_LEVEL || 'info',
    jwtSecret,
    adminApiKey,
    // Demo mode lets anyone mint any tier (and implies public stats). Never enable it for real traffic.
    demoMode: env.DEMO_MODE === 'true',
    // Read-only node status and counters for the dashboard. Safe to enable without demo mode.
    publicStats: env.PUBLIC_STATS === 'true' || env.DEMO_MODE === 'true',
    // Number of reverse proxies in front of the app. 0 means X-Forwarded-For is ignored.
    trustProxy: int(env, 'TRUST_PROXY', 0),
    corsOrigins: (env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),
    upstreamUrl: env.UPSTREAM_URL || '',
    failureMode: oneOf(env, 'FAILURE_MODE', FAILURE_MODES, 'local'),
    // With N nodes, each local fallback limiter enforces 1/N of the limit.
    clusterSize: int(env, 'CLUSTER_SIZE', 1, 1),
    shutdownTimeoutMs: int(env, 'SHUTDOWN_TIMEOUT_MS', 10000),
    redis: {
      url: env.REDIS_URL || '',
      host: env.REDIS_HOST || '127.0.0.1',
      port: int(env, 'REDIS_PORT', 6379, 1),
      password: env.REDIS_PASSWORD || undefined,
      commandTimeoutMs: int(env, 'REDIS_COMMAND_TIMEOUT_MS', 200, 1),
    },
    breaker: {
      failureThreshold: int(env, 'BREAKER_FAILURE_THRESHOLD', 3, 1),
      recoveryTimeoutMs: int(env, 'BREAKER_RECOVERY_MS', 5000, 1),
    },
  };
}

module.exports = { loadConfig, FAILURE_MODES };
