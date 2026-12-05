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

/** Requests since the previous poll. Compared per node so restarts and outages do not skew it. */
export function delta(previous, current) {
  const out = { allowed: 0, blocked: 0 };
  for (const node of current) {
    const before = previous.find((p) => p.id === node.id);
    if (node.status !== "UP" || before?.status !== "UP") continue;
    const restarted = node.uptime < before.uptime;
    for (const field of ["allowed", "blocked"]) {
      out[field] += restarted ? node[field] : node[field] - before[field];
    }
  }
  return out;
}
