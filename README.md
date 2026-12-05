# 🛡️ NexusFlowController

A distributed rate-limiting API gateway built with Node.js and Redis. Three nodes behind Nginx enforce one shared quota per client, keep limiting when Redis fails, and expose metrics, dashboards and alerts.

## Architecture

```
            Client
              │
              ▼
   Nginx :8080  ──────────► serves the React dashboard
     │ round-robin
     ├────────────┬────────────┐
     ▼            ▼            ▼
   node1        node2        node3 ──────► optional upstream service (/proxy/*)
     └────────────┼────────────┘
                  ▼
        Redis (GCRA Lua script)

   Prometheus :9090 scrapes each node ──► Grafana :4000
```

Only Nginx is public. App nodes and Redis publish no ports; Prometheus and Grafana listen on localhost only.

## Features

- **GCRA rate limiting** (token-bucket behaviour) in one atomic Lua script, using Redis server time
- **Standard headers:** `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset`, `Retry-After`
- **Failure handling:** circuit breaker with a single half-open probe, automatic reconnect, and a choice of `local`, `open` or `closed` behaviour while Redis is down
- **JWT tiers:** anonymous clients are limited per IP, authenticated clients per account
- **Gateway mode:** rate limit and forward `/proxy/*` to your own service
- **Operations:** structured logs with request IDs, liveness and readiness checks, graceful shutdown, Prometheus metrics, provisioned Grafana dashboard, alert rules
- **Quality:** unit, API and real-Redis integration tests; CI with lint, audit, full-stack boot and load test

## Quick start

Requires Docker.

```bash
git clone https://github.com/himanshisonkusale/NexusFlowController.git nexusflow
cd nexusflow
cp .env.example .env        # then fill in every secret
docker compose up -d --build --wait
```

| URL | What |
|-----|------|
| http://localhost:8080 | Dashboard |
| http://localhost:8080/api/data | Rate-limited endpoint |
| http://localhost:9090 | Prometheus |
| http://localhost:4000 | Grafana (user `admin`, password from `.env`) |

## Rate limits

| Tier | Burst | Sustained | Identified by |
|------|-------|-----------|---------------|
| anonymous | 5 | 1 every 12 s | IP address |
| premium | 100 | 1 every 0.6 s | token subject |

## API

| Method | Path | Notes |
|--------|------|-------|
| GET | `/api/data` | Rate limited. Optional `Authorization: Bearer <token>`; an invalid token gets 401 |
| POST | `/token` | Body `{"tier":"premium","subject":"customer-1"}`. Needs `X-Admin-Key` unless `DEMO_MODE=true`. 20/min |
| ANY | `/proxy/*` | Only when `UPSTREAM_URL` is set |
| GET | `/health`, `/health/ready` | Liveness and readiness |
| GET | `/metrics` | Internal only; Nginx does not expose it |
| GET | `/stats` | Needs `PUBLIC_STATS` or `DEMO_MODE`; used by the dashboard |

```bash
curl -i http://localhost:8080/api/data

curl -X POST http://localhost:8080/token \
  -H "Content-Type: application/json" -H "X-Admin-Key: $ADMIN_API_KEY" \
  -d '{"tier":"premium","subject":"customer-1"}'
```

## Configuration

| Variable | Default | Meaning |
|----------|---------|---------|
| `JWT_SECRET` | required in production | At least 32 characters |
| `ADMIN_API_KEY` | empty | Allows token issuing; at least 16 characters |
| `DEMO_MODE` | `false` | Public token issuing; also enables `/stats`. **Never enable for real traffic** |
| `PUBLIC_STATS` | `false` | Read-only `/stats` for the dashboard. For a public demo, use this with `DEMO_MODE=false` |
| `FAILURE_MODE` | `local` | `local`, `open` or `closed` |
| `UPSTREAM_URL` | empty | Service protected by gateway mode |
| `TRUST_PROXY` | `0` | Number of trusted proxies (`1` in Compose) |
| `CLUSTER_SIZE` | `1` | Divides the local fallback limit between nodes |
| `REDIS_URL` or `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD` | local Redis | Connection |
| `LOG_LEVEL` | `info` | pino level |

## Design decisions and trade-offs

| Decision | Why | Cost |
|----------|-----|------|
| GCRA instead of a fixed window | A fixed window lets up to twice the limit through around a boundary | Less intuitive than a counter |
| Logic in Lua | Read, decide and write happen atomically, with one round trip | Logic lives in two languages (the fallback mirrors it in JS) |
| Redis `TIME` as the clock | Node clock drift cannot change decisions | Limits depend on the Redis host clock |
| Local fallback by default | Stays available and still limits during an outage | Approximate: each node enforces `limit / CLUSTER_SIZE`, at least 1 |
| Breaker ignores script and argument errors | Bad input must not switch protection off | Needs a rule for which errors mean "outage" |
| Nginx overwrites `X-Forwarded-For` | Clients cannot choose their own rate-limit key | A CDN in front of Nginx would need `real_ip` configuration |

### Known limitations

- Redis is a single instance; there is no Sentinel or Cluster failover.
- Anonymous IPv6 clients are limited per address, not per prefix.
- In demo mode every new token gets a fresh quota.
- Tiers are defined in code (`src/utils/tierConfig.js`).
- Issued tokens cannot be revoked before they expire (1 hour).
- TLS must be terminated by your hosting platform or an added Nginx certificate.

## Development

```bash
npm ci
npm test            # unit and API tests; no Redis needed
npm run lint

# include the real-Redis tests
docker run -d --rm -p 6380:6379 --name test-redis redis:7.4-alpine
TEST_REDIS_URL=redis://127.0.0.1:6380 npm test

# dashboard with hot reload on :5000 (needs the Compose stack running)
cd dashboard && npm ci && npm start
```

## Load testing

```bash
k6 run load/load-test.js      # needs DEMO_MODE=true, or -e ADMIN_KEY=...
```

The script measures allowed and rejected traffic as separate scenarios.

### Measured results

One 60 s run on 6 December 2026: full Compose stack and k6 on the same Windows 11 laptop under Docker Desktop.

| Scenario | Offered load | p95 | p99 | Checks passed |
|----------|--------------|-----|-----|---------------|
| Allowed (within quota) | 20 req/s | 9.14 ms | 16.55 ms | 100% |
| Rejected (flooding one client) | 300 req/s | 7.94 ms | 17.40 ms | 100% |

19,217 requests in total with no unexpected status codes. The load is a fixed arrival rate, so these figures show latency at that rate, **not maximum throughput**.

## Failure drills

```bash
docker compose stop redis     # limits continue per node; dashboard shows "redis down"
docker compose start redis    # nodes reconnect without a restart
docker compose stop node2     # Nginx routes around it
docker compose start node2
```

## Project layout

```
src/            app factory, server, config, limiter, middleware, utils
test/           unit, API and Redis integration tests
dashboard/      React + Vite dashboard
nginx/          load balancer config and image (includes the dashboard)
monitoring/     Prometheus, alert rules, Grafana provisioning
load/           k6 scenarios
```

## Author

Built by [Himanshi Sonkusale](https://github.com/himanshisonkusale)
