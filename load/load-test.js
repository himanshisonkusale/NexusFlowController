// Measures the allowed and rejected paths separately, so rejections cannot
// pass for throughput. Requires DEMO_MODE=true, or ADMIN_KEY for token issuing.
//   k6 run -e BASE_URL=http://localhost:8080 load/load-test.js
import http from 'k6/http';
import { check, fail } from 'k6';
import exec from 'k6/execution';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:8080';
const ACCOUNTS = Number(__ENV.ACCOUNTS || 15);
const RATE = Number(__ENV.RATE || 20);

http.setResponseCallback(http.expectedStatuses(200, 429));

export const options = {
  scenarios: {
    // Stays inside quota: 15 premium accounts allow 25 req/s sustained plus bursts.
    allowed: { executor: 'constant-arrival-rate', exec: 'allowed', rate: RATE, timeUnit: '1s', duration: '60s', preAllocatedVUs: 20 },
    // Floods one anonymous client, so nearly everything is rejected.
    rejected: { executor: 'constant-arrival-rate', exec: 'rejected', rate: 300, timeUnit: '1s', duration: '60s', preAllocatedVUs: 50 },
  },
  thresholds: {
    'http_req_duration{scenario:allowed}': ['p(95)<100'],
    'http_req_duration{scenario:rejected}': ['p(95)<100'],
    'checks{scenario:allowed}': ['rate>0.99'],
    'checks{scenario:rejected}': ['rate>0.99'],
    http_req_failed: ['rate<0.01'],
  },
};

export function setup() {
  const headers = { 'Content-Type': 'application/json' };
  if (__ENV.ADMIN_KEY) headers['X-Admin-Key'] = __ENV.ADMIN_KEY;
  const tokens = [];
  for (let i = 0; i < ACCOUNTS; i += 1) {
    const res = http.post(`${BASE_URL}/token`, JSON.stringify({ tier: 'premium' }), { headers });
    if (res.status !== 200) fail(`token request failed: ${res.status}`);
    tokens.push(res.json('token'));
  }
  return { tokens };
}

export function allowed({ tokens }) {
  const token = tokens[exec.scenario.iterationInTest % tokens.length];
  const res = http.get(`${BASE_URL}/api/data`, { headers: { Authorization: `Bearer ${token}` } });
  check(res, { 'allowed (200)': (r) => r.status === 200 });
}

export function rejected() {
  const res = http.get(`${BASE_URL}/api/data`);
  check(res, { 'handled (200 or 429)': (r) => r.status === 200 || r.status === 429 });
}
