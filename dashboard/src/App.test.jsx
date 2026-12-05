import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import App from "./App.jsx";
import { delta, fetchNode, totals } from "./stats.js";

const up = (id, uptime, allowed, blocked) => ({ id, status: "UP", uptime, allowed, blocked });

describe("dashboard", () => {
  it("renders", () => {
    expect(renderToString(<App />)).toContain("CLUSTER NODES");
  });

  it("sums counters across nodes, ignoring ones that are down", () => {
    const nodes = [up("node1", 1, 3, 1), up("node2", 1, 5, 1), { id: "node3", status: "DOWN" }];
    expect(totals(nodes)).toEqual({ allowed: 8, blocked: 2, total: 10, blockRate: 20 });
  });

  it("handles restarts and recoveries without negative or inflated traffic", () => {
    const before = [up("node1", 100, 50, 5), up("node2", 100, 10, 0), { id: "node3", status: "DOWN" }];
    const after = [up("node1", 2, 1, 0), up("node2", 102, 14, 1), up("node3", 100, 900, 9)];
    expect(delta(before, after)).toEqual({ allowed: 5, blocked: 1 });
  });

  it("distinguishes disabled stats from a dead node", async () => {
    const node = await fetchNode("node1", async () => ({ ok: false, status: 404 }));
    expect(node.status).toBe("NO STATS");
  });

  it("marks a node down when its request fails", async () => {
    const node = await fetchNode("node1", async () => ({ ok: false, status: 502 }));
    expect(node).toEqual({ id: "node1", status: "DOWN" });
  });
});
