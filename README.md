<div align="center">

# 🛡️ NexusFlowController

**A distributed rate-limiting API gateway built with Node.js, Redis and Nginx**

[![CI](https://github.com/himanshisonkusale/NexusFlowController/actions/workflows/ci.yml/badge.svg)](https://github.com/himanshisonkusale/NexusFlowController/actions/workflows/ci.yml)
![Node](https://img.shields.io/badge/node-22+-339933?logo=nodedotjs&logoColor=white)
![Redis](https://img.shields.io/badge/redis-7.4-DC382D?logo=redis&logoColor=white)
![Docker](https://img.shields.io/badge/docker-compose-2496ED?logo=docker&logoColor=white)
[![License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

</div>

Three app nodes behind Nginx enforce **one shared quota per client**, keep limiting when Redis fails, and report what they are doing through Prometheus and Grafana.

**Contents:** [Screenshots](#-screenshots) · [Architecture](#-architecture) · [Features](#-features) · [Quick start](#-quick-start) · [API](#-api) · [Configuration](#-configuration) · [Testing](#-testing) · [Design decisions](#-design-decisions-and-trade-offs)

---

## 📸 Screenshots

### Live cluster dashboard

![Dashboard with cluster totals, a request path from Nginx through three nodes to Redis, a stacked traffic chart, and a request bench showing the remaining premium quota](media/live-dashboard.png)

Served at `http://localhost:8080`, with light and dark themes:

- **Request path:** traffic moving from Nginx through each node to Redis, with node, circuit and Redis health
- **Traffic:** allowed and blocked requests per poll, with a table view
- **Request bench:** send single requests or bursts and watch your quota drain and refill

### Grafana: throughput and latency

![Grafana panels showing decisions per second, with blocked anonymous traffic far above allowed premium traffic, and p95 latency by route](media/dashboard.png)

During a k6 run, a flood from one anonymous client is rejected while premium accounts continue to be served. The second panel tracks p95 latency for each route.

### Grafana: decision source and Redis health

![Grafana panels showing all rate limit decisions coming from Redis, and node2's Redis connection staying up](media/dash.png)

All decisions in this window came from Redis, with no local fallback, and `node2` stayed connected throughout.

---

## 🧩 Architecture

```mermaid
flowchart TD
    C[Client] --> N["Nginx :8080<br/>load balancer + React dashboard"]
    N --> A[node1]
    N --> B[node2]
    N --> D[node3]
    A --> R[("Redis<br/>GCRA Lua script")]
    B --> R
    D --> R
    A -.->|"/proxy/*"| U[Optional upstream service]
    B -.->|"/proxy/*"| U
    D -.->|"/proxy/*"| U
    P[Prometheus :9090] -- scrapes each node --> A
    P --> B
    P --> D
    G[Grafana :4000] --> P
```

Only Nginx is public. App nodes and Redis publish no ports; Prometheus and Grafana listen on localhost only.

### How a request is handled

1. Nginx picks a node and sets `X-Forwarded-For` to the real client address.
2. The node identifies the caller: by IP when anonymous, by account when a valid token is sent.
3. One Lua script in Redis decides atomically whether the request fits the quota.
4. The node answers with `RateLimit-*` headers, and `429` with `Retry-After` when over the limit.

---

## ✨ Features

| Area | What you get |
|------|--------------|
| Rate limiting | GCRA (token-bucket behaviour) in one atomic Lua script, using Redis server time |
| Resilience | Circuit breaker with a single half-open probe, automatic reconnect, local fallback limiter |
| Authentication | JWT tiers; anonymous clients limited per IP, authenticated clients per account |
| Gateway mode | Rate limit and forward `/proxy/*` to your own service |
| Observability | Structured logs with request IDs, Prometheus metrics, provisioned Grafana dashboard, alert rules |
| Operations | Liveness and readiness checks, graceful shutdown, non-root containers, validated configuration |
| Quality | Unit, API and real-Redis integration tests; CI with lint, audit, full-stack boot and load test |

---

## 🚀 Quick start

Requires [Docker](https://docs.docker.com/get-docker/).

```bash
git clone https://github.com/himanshisonkusale/NexusFlowController.git
cd NexusFlowController
cp .env.example .env        # then fill in the four empty secrets
docker compose up -d --build --wait
```

Generate each secret with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

| URL | What |
|-----|------|
| http://localhost:8080 | Live cluster dashboard and request bench |
| http://localhost:8080/api/data | Rate-limited endpoint |
| http://localhost:4000 | Grafana (user `admin`, password `GRAFANA_PASSWORD`) → Dashboards → NexusFlow |
| http://localhost:9090 | Prometheus |

Stop everything with `docker compose down`.

---

## 📊 Rate limits

| Tier | Burst | Sustained | Identified by |
|------|-------|-----------|---------------|
| anonymous | 5 | 1 every 12 s | IP address |
| premium | 100 | 1 every 0.6 s | token subject |

---

## 🔌 API

| Method | Path | Notes |
|--------|------|-------|
| GET | `/api/data` | Rate limited. Optional `Authorization: Bearer <token>`; an invalid token gets 401 |
| POST | `/token` | Body `{"tier":"premium","subject":"customer-1"}`. Needs `X-Admin-Key` unless `DEMO_MODE=true`. 20/min per IP |
| ANY | `/proxy/*` | Only when `UPSTREAM_URL` is set |
| GET | `/health`, `/health/ready` | Liveness and readiness |
| GET | `/metrics` | Internal only; Nginx does not expose it |
| GET | `/stats` | Needs `PUBLIC_STATS` or `DEMO_MODE`; used by the dashboard |

```bash
# anonymous request
curl -i http://localhost:8080/api/data

# issue a premium token as admin
curl -X POST http://localhost:8080/token \
  -H "Content-Type: application/json" \
  -H "X-Admin-Key: $ADMIN_API_KEY" \
  -d '{"tier":"premium","subject":"customer-1"}'

# use it
curl -i http://localhost:8080/api/data -H "Authorization: Bearer $TOKEN"
```

---

## 🔧 Configuration

| Variable | Default | Meaning |
|----------|---------|---------|
| `JWT_SECRET` | required in production | At least 32 characters |
| `ADMIN_API_KEY` | empty | Allows token issuing; at least 16 characters |
| `DEMO_MODE` | `false` | Public token issuing; also enables `/stats`. **Never enable for real traffic** |
| `PUBLIC_STATS` | `false` | Read-only `/stats` for the dashboard. For a public demo, use this with `DEMO_MODE=false` |
| `FAILURE_MODE` | `local` | Behaviour while Redis is down: `local`, `open` or `closed` |
| `UPSTREAM_URL` | empty | Service protected by gateway mode |
| `TRUST_PROXY` | `0` | Number of trusted proxies (`1` in Compose) |
| `CLUSTER_SIZE` | `1` | Divides the local fallback limit between nodes |
| `REDIS_URL` or `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD` | local Redis | Connection |
| `LOG_LEVEL` | `info` | pino log level |

`.env.example` turns `DEMO_MODE` on for local use.

---

## 🧪 Testing

```bash
npm ci
npm run lint
npm test            # unit and API tests; no Redis needed

# include the real-Redis tests (concurrency, expiry, reconnect)
docker run -d --rm -p 6380:6379 --name test-redis redis:7.4-alpine
TEST_REDIS_URL=redis://127.0.0.1:6380 npm test
docker stop test-redis

# dashboard
cd dashboard && npm ci && npm test
npm start           # hot reload on :5000, needs the Compose stack running
```

### Load testing with k6

```bash
k6 run load/load-test.js      # needs DEMO_MODE=true, or -e ADMIN_KEY=...
```

The script measures allowed and rejected traffic as separate scenarios.

| Scenario | Offered load | p95 | p99 | Checks passed |
|----------|--------------|-----|-----|---------------|
| Allowed (within quota) | 20 req/s | 9.14 ms | 16.55 ms | 100% |
| Rejected (flooding one client) | 300 req/s | 7.94 ms | 17.40 ms | 100% |

One 60 s run on 6 December 2026, with the full Compose stack and k6 on the same Windows 11 laptop under Docker Desktop: 19,217 requests with no unexpected status codes. The load is a fixed arrival rate, so these figures show latency at that rate, **not maximum throughput**.

### Failure drills

```bash
docker compose stop redis     # limits continue per node; dashboard shows "redis down"
docker compose start redis    # nodes reconnect without a restart
docker compose stop node2     # Nginx routes around it
docker compose start node2
```

---

## 🧠 Design decisions and trade-offs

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
- Alert rules are evaluated by Prometheus, but no notification channel is configured.
- TLS must be terminated by your hosting platform or an added Nginx certificate.

---

## 📁 Project layout

```
src/            app factory, server, config, limiter, middleware, utils
test/           unit, API and Redis integration tests
dashboard/      React + Vite dashboard
nginx/          load balancer config and image (includes the dashboard)
monitoring/     Prometheus, alert rules, Grafana provisioning
load/           k6 scenarios
media/          screenshots
```

---

<div align="center">

Built by [Himanshi Sonkusale](https://github.com/himanshisonkusale) · [MIT License](LICENSE)

</div>
