'use strict';

/*
 * GCRA (Generic Cell Rate Algorithm), equivalent to a token bucket.
 * A client may burst up to `limit` requests, then gets one more every
 * windowMs / limit. Unlike a fixed window, there is no boundary where twice
 * the limit slips through. Only one number is stored per client: the
 * "theoretical arrival time" (TAT).
 *
 * The Lua script and the JavaScript function below must stay equivalent.
 * Both return [allowed, remaining, retryAfterMs, resetMs].
 */
const GCRA_LUA = `
local limit = tonumber(ARGV[1])
local windowMs = tonumber(ARGV[2])

-- Redis time, so clock drift between app nodes cannot affect decisions
local t = redis.call('TIME')
local now = t[1] * 1000 + math.floor(t[2] / 1000)

local interval = math.ceil(windowMs / limit)
local burst = interval * limit

local tat = tonumber(redis.call('GET', KEYS[1])) or now
if tat < now then tat = now end

local newTat = tat + interval
local allowAt = newTat - burst

if now < allowAt then
  return {0, 0, allowAt - now, tat - now}
end

redis.call('SET', KEYS[1], string.format('%.0f', newTat), 'PX', newTat - now)
return {1, math.floor((now - allowAt) / interval), 0, newTat - now}
`;

function gcra(storedTat, now, limit, windowMs) {
  const interval = Math.ceil(windowMs / limit);
  const burst = interval * limit;
  const tat = Math.max(storedTat ?? now, now);
  const newTat = tat + interval;
  const allowAt = newTat - burst;

  if (now < allowAt) {
    return { tat: storedTat, result: [0, 0, allowAt - now, tat - now] };
  }
  return { tat: newTat, result: [1, Math.floor((now - allowAt) / interval), 0, newTat - now] };
}

module.exports = { GCRA_LUA, gcra };
