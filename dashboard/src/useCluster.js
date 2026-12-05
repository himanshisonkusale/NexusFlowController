import { useEffect, useState } from "react";
import { NODE_IDS, delta, fetchNode } from "./stats.js";

const POLL_MS = 2000;
const HISTORY = 30;

/** Polls every node. The next poll is scheduled only after the previous one finishes. */
export function useCluster() {
  const [nodes, setNodes] = useState(NODE_IDS.map((id) => ({ id, status: "CHECKING" })));
  const [history, setHistory] = useState([]);

  useEffect(() => {
    let timer;
    let stopped = false;
    let previous = [];

    async function poll() {
      const current = await Promise.all(NODE_IDS.map((id) => fetchNode(id)));
      if (stopped) return;
      const point = { time: new Date().toLocaleTimeString(), ...delta(previous, current) };
      previous = current;
      setNodes(current);
      setHistory((h) => [...h, point].slice(-HISTORY));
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
