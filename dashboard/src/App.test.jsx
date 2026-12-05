import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import App from "./App.jsx";
import { createToken, estimateRemaining, readQuota, sendRequest } from "./api.js";
import { niceMax } from "./components/TrafficChart.jsx";
import { delta, fetchNode, formatUptime, summarize, totals } from "./stats.js";

const up = (id, uptime, allowed, blocked) => ({ id, status: "UP", uptime, allowed, blocked, redis: "up", circuit: "CLOSED" });
const down = (id) => ({ id, status: "DOWN" });
const response = (status, body, headers = {}) => async () => ({
  status,
  json: async () => body,
  headers: new Headers(headers),
});

describe("dashboard", () => {
  it("renders every section", () => {
    const html = renderToString(<App />);
    for (const text of ["Request path", "Traffic", "Request bench", "Generate token", "Send request"]) {
      expect(html).toContain(text);
    }
  });
});

describe("cluster figures", () => {
  it("sums counters across nodes, ignoring ones that are down", () => {
    const nodes = [up("node1", 1, 3, 1), up("node2", 1, 5, 1), down("node3")];
    expect(totals(nodes)).toEqual({ allowed: 8, blocked: 2, total: 10, blockRate: 20 });
  });

  it("handles restarts and recoveries without negative or inflated traffic", () => {
    const before = [up("node1", 100, 50, 5), up("node2", 100, 10, 0), down("node3")];
    const after = [up("node1", 2, 1, 0), up("node2", 102, 14, 1), up("node3", 100, 900, 9)];
    expect(delta(before, after)).toEqual({ allowed: 5, blocked: 1 });
  });

  it("distinguishes disabled stats from a dead node", async () => {
    expect((await fetchNode("node1", async () => ({ ok: false, status: 404 }))).status).toBe("NO STATS");
    expect(await fetchNode("node1", async () => ({ ok: false, status: 502 }))).toEqual(down("node1"));
  });

  it("describes cluster health", () => {
    expect(summarize([up("a", 1, 0, 0)]).tone).toBe("ok");
    expect(summarize([up("a", 1, 0, 0), down("b")])).toEqual({ tone: "warn", text: "b unreachable" });
    expect(summarize([{ ...up("a", 1, 0, 0), redis: "down" }]).tone).toBe("warn");
    expect(summarize([down("a")]).tone).toBe("bad");
    expect(summarize([{ id: "a", status: "NO STATS" }]).tone).toBe("idle");
  });

  it("formats uptime and picks round axis limits", () => {
    expect([formatUptime(42), formatUptime(125), formatUptime(7300)]).toEqual(["42s", "2m 5s", "2h 1m"]);
    expect([niceMax(0), niceMax(7), niceMax(320), niceMax(1001)]).toEqual([4, 10, 400, 2000]);
  });
});

describe("request bench", () => {
  const headers = { "RateLimit-Limit": "5", "RateLimit-Remaining": "0", "RateLimit-Reset": "60" };

  it("reads the quota from response headers and estimates the refill", () => {
    const quota = readQuota(new Headers(headers), 0);
    expect(quota).toEqual({ limit: 5, remaining: 0, reset: 60, at: 0 });
    expect([0, 11_000, 12_000, 36_000, 90_000].map((t) => estimateRemaining(quota, t))).toEqual([0, 0, 1, 3, 5]);
    expect(readQuota(new Headers())).toBeNull();
  });

  it("sends the token only when there is one", async () => {
    const sent = [];
    const fetcher = async (path, options) => {
      sent.push(options.headers);
      return response(200, { node: "node1" }, headers)();
    };
    await sendRequest("", fetcher);
    await sendRequest("abc", fetcher);
    expect(sent).toEqual([{}, { Authorization: "Bearer abc" }]);
  });

  it("explains when public token creation is disabled", async () => {
    const { error } = await createToken("premium", response(403, {}));
    expect(error.data.message).toMatch(/disabled/);
    expect(await createToken("premium", response(200, { token: "t" }))).toEqual({ token: "t" });
  });

  it("reports network failures", async () => {
    const result = await sendRequest("", async () => {
      throw new Error("offline");
    });
    expect(result.status).toBe("NETWORK ERROR");
  });
});
