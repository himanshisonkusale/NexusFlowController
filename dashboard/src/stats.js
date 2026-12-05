export const NODE_IDS = ["node1", "node2", "node3"];

/** Reads one node's status. A failed request means the node is down. */
export async function fetchNode(id, fetcher = fetch) {
  try {
    const res = await fetcher(`/nodes/${id}/stats`, { signal: AbortSignal.timeout(1500) });
    if (res.status === 404) return { id, status: "NO STATS" };
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return { ...(await res.json()), id, status: "UP" };
  } catch {
    return { id, status: "DOWN" };
  }
}

/** Counters are per process, so cluster figures are the sum over reachable nodes. */
export function totals(nodes) {
  const sum = (field) => nodes.reduce((acc, node) => acc + (node[field] ?? 0), 0);
  const allowed = sum("allowed");
  const blocked = sum("blocked");
  const total = allowed + blocked;
  return { allowed, blocked, total, blockRate: total ? Math.round((blocked / total) * 100) : 0 };
}

/** One node's requests since the previous poll. A restart resets its counters. */
export function nodeDelta(previous, node) {
  const before = previous.find((p) => p.id === node.id);
  if (node.status !== "UP" || before?.status !== "UP") return { allowed: 0, blocked: 0 };
  const restarted = node.uptime < before.uptime;
  const since = (field) => (restarted ? node[field] : node[field] - before[field]);
  return { allowed: since("allowed"), blocked: since("blocked") };
}

/** Cluster requests since the previous poll. */
export function delta(previous, current) {
  return current.reduce(
    (out, node) => {
      const d = nodeDelta(previous, node);
      return { allowed: out.allowed + d.allowed, blocked: out.blocked + d.blocked };
    },
    { allowed: 0, blocked: 0 }
  );
}

/** A one-line verdict on the cluster. tone is "ok", "warn", "bad" or "idle". */
export function summarize(nodes) {
  if (nodes.every((n) => n.status === "CHECKING")) return { tone: "idle", text: "Contacting the cluster" };
  if (nodes.every((n) => n.status === "NO STATS")) return { tone: "idle", text: "Node stats are turned off" };

  const down = nodes.filter((n) => n.status === "DOWN");
  if (down.length === nodes.length) return { tone: "bad", text: "No node is reachable" };
  if (down.length) return { tone: "warn", text: `${down.map((n) => n.id).join(", ")} unreachable` };

  if (nodes.some((n) => n.redis === "down")) return { tone: "warn", text: "Redis unreachable, running degraded" };
  if (nodes.some((n) => n.circuit && n.circuit !== "CLOSED")) return { tone: "warn", text: "Circuit breaker recovering" };
  return { tone: "ok", text: `All ${nodes.length} nodes serving` };
}

export function formatUptime(seconds) {
  const s = Math.floor(seconds);
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${s % 60}s`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
  return `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h`;
}
