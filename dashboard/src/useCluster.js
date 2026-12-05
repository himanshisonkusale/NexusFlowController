import { useEffect, useState } from "react";
import { NODE_IDS, delta, fetchNode, nodeDelta } from "./stats.js";

export const POLL_MS = 2000;
export const HISTORY = 40;

const INITIAL = NODE_IDS.map((id) => ({ id, status: "CHECKING", recent: { allowed: 0, blocked: 0 } }));

/** Polls every node. The next poll is scheduled only after the previous one finishes. */
export function useCluster() {
  const [nodes, setNodes] = useState(INITIAL);
  const [history, setHistory] = useState([]);

  useEffect(() => {
    let timer;
    let stopped = false;
    let previous = null;

    async function poll() {
      const current = await Promise.all(NODE_IDS.map((id) => fetchNode(id)));
      if (stopped) return;
      const before = previous ?? [];
      setNodes(current.map((node) => ({ ...node, recent: nodeDelta(before, node) })));
      // The first poll has nothing to compare against, so it is not a data point.
      if (previous) {
        const point = { time: new Date().toLocaleTimeString(), ...delta(before, current) };
        setHistory((h) => [...h, point].slice(-HISTORY));
      }
      previous = current;
      timer = setTimeout(poll, POLL_MS);
    }

    poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, []);

  return { nodes, history };
}
