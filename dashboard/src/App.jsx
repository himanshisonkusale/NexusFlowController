import FlowMap from "./components/FlowMap.jsx";
import Ledger from "./components/Ledger.jsx";
import Mark from "./components/Mark.jsx";
import RequestBench from "./components/RequestBench.jsx";
import TrafficChart from "./components/TrafficChart.jsx";
import { summarize, totals } from "./stats.js";
import { useCluster } from "./useCluster.js";

export default function App() {
  const { nodes, history } = useCluster();
  const verdict = summarize(nodes);
  const known = nodes.some((n) => n.status === "UP");

  return (
    <div className="shell">
      <header className="masthead">
        <div className="brand">
          <Mark />
          <div>
            <h1>NexusFlow<span>Controller</span></h1>
            <p>Distributed rate limiting</p>
          </div>
        </div>
        <p className={`verdict verdict-${verdict.tone}`} role="status">
          <i aria-hidden="true" />
          {verdict.text}
        </p>
      </header>

      <Ledger stats={totals(nodes)} known={known} />

      <main className="workspace">
        <div className="column-main">
          <FlowMap nodes={nodes} />
          <TrafficChart history={history} />
        </div>
        <RequestBench />
      </main>

      <footer className="colophon">
        <span>Totals count from each node's last start</span>
        <a href="https://github.com/himanshisonkusale/NexusFlowController">Source on GitHub</a>
      </footer>
    </div>
  );
}
