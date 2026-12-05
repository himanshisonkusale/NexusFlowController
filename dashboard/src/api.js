const WINDOW_SECONDS = 60;
const FORBIDDEN_TOKEN = "Public token creation is disabled on this server. Anonymous requests still work.";

async function call(path, options, fetcher) {
  const started = performance.now();
  try {
    const res = await fetcher(path, options);
    const data = await res.json().catch(() => null);
    return { status: res.status, data, quota: readQuota(res.headers), ms: Math.round(performance.now() - started) };
  } catch {
    return { status: "NETWORK ERROR", data: null, quota: null, ms: null };
  }
}

/** The server's view of the caller's quota, taken from the RateLimit headers. */
export function readQuota(headers, at = Date.now()) {
  const limit = Number(headers?.get("ratelimit-limit"));
  if (!limit) return null;
  return {
    limit,
    remaining: Number(headers.get("ratelimit-remaining")),
    reset: Number(headers.get("ratelimit-reset")),
    at,
  };
}

/**
 * Estimates the quota between requests. `reset` is the time until the bucket is
 * full again, and one slot returns every WINDOW_SECONDS / limit.
 */
export function estimateRemaining(quota, now = Date.now()) {
  const elapsed = Math.max(0, (now - quota.at) / 1000);
  const interval = WINDOW_SECONDS / quota.limit;
  const missing = Math.ceil(Math.max(0, quota.reset - elapsed) / interval);
  return Math.min(quota.limit, Math.max(quota.remaining, quota.limit - missing));
}

export async function createToken(tier, fetcher = fetch) {
  const res = await call(
    "/token",
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tier }) },
    fetcher
  );
  if (res.status === 200) return { token: res.data.token };
  return { error: res.status === 403 ? { ...res, data: { message: FORBIDDEN_TOKEN } } : res };
}

export function sendRequest(token, fetcher = fetch) {
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  return call("/api/data", { headers }, fetcher);
}
