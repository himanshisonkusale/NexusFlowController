import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from "recharts";
import RequestTester from "./RequestTester.jsx";
import { useCluster } from "./useCluster.js";
import { totals } from "./stats.js";
import { panel, heading } from "./styles.js";

const ICONS = { UP: "🟢", DOWN: "🔴", CHECKING: "🟡", "NO STATS": "⚪" };
const SERIES = { allowed: "#00ff88", blocked: "#ff4444" };

function NodeCard({ node }) {
  const color = node.status === "DOWN" ? "#ff4444" : "#00ff88";
  return (
    <div style={{ flex: "1 1 180px", padding: 20, borderRadius: 12, background: "#0d0d1a", border: `1px solid ${color}44`, textAlign: "center" }}>
      <div style={{ fontSize: "1.8rem", marginBottom: 8 }}>{ICONS[node.status]}</div>
      <div style={{ fontWeight: "bold" }}>{node.id}</div>
      <div style={{ color, fontSize: "0.85rem", marginTop: 4 }}>{node.status}</div>
      {node.status === "UP" && (
        <div style={{ color: "#777", fontSize: "0.75rem", marginTop: 6 }}>
          ⏱ {Math.floor(node.uptime)}s · redis {node.redis} · circuit {node.circuit}
        </div>
      )}
    </div>
  );
}

function StatCard({ label, value, color }) {
  return (
    <div style={{ background: "#0d0d1a", padding: 20, borderRadius: 12, border: `1px solid ${color}33`, textAlign: "center" }}>
      <div style={{ color, fontSize: "2rem", fontWeight: "bold" }}>{value}</div>
      <div style={{ color: "#777", fontSize: "0.75rem", marginTop: 4 }}>{label}</div>
    </div>
  );
}

export default function App() {
  const { nodes, history } = useCluster();
  const stats = totals(nodes);

  return (
    <div style={{ background: "#080810", minHeight: "100vh", color: "white", padding: 30, fontFamily: "'Courier New', monospace" }}>
      <header style={{ textAlign: "center", marginBottom: 40 }}>
        <div style={{ fontSize: "3rem" }}>🛡️</div>
        <h1 style={{ color: "#00ff88", fontSize: "2.5rem", margin: 0, letterSpacing: 3 }}>NexusFlowController</h1>
        <p style={{ color: "#777", letterSpacing: 2, fontSize: "0.85rem" }}>DISTRIBUTED RATE LIMITING SYSTEM</p>
      </header>

      <h2 style={heading}>⚡ CLUSTER NODES</h2>
      <div style={{ display: "flex", gap: 15, marginBottom: 30, flexWrap: "wrap" }}>
        {nodes.map((node) => <NodeCard key={node.id} node={node} />)}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 15, marginBottom: 30 }}>
        <StatCard label="ALLOWED" value={stats.allowed} color="#00ff88" />
        <StatCard label="BLOCKED" value={stats.blocked} color="#ff4444" />
        <StatCard label="TOTAL" value={stats.total} color="#ffaa00" />
        <StatCard label="BLOCK RATE" value={`${stats.blockRate}%`} color="#aa88ff" />
      </div>

      <div style={panel}>
        <h2 style={heading}>📈 LIVE TRAFFIC (requests per poll)</h2>
        <ResponsiveContainer width="100%" height={250}>
          <AreaChart data={history}>
            <CartesianGrid strokeDasharray="3 3" stroke="#ffffff08" />
            <XAxis dataKey="time" stroke="#666" tick={{ fontSize: 10 }} />
            <YAxis stroke="#666" tick={{ fontSize: 10 }} allowDecimals={false} />
            <Tooltip contentStyle={{ background: "#0d0d1a", border: "1px solid #333", borderRadius: 8 }} />
            <Legend />
            {Object.entries(SERIES).map(([key, color]) => (
              <Area key={key} type="monotone" dataKey={key} stroke={color} fill={color} fillOpacity={0.15} strokeWidth={2} />
            ))}
          </AreaChart>
        </ResponsiveContainer>
      </div>

      <RequestTester />

      <footer style={{ textAlign: "center", marginTop: 30, color: "#555", fontSize: "0.75rem", letterSpacing: 2 }}>
        NEXUSFLOWCONTROLLER • STATS REQUIRE DEMO_MODE
      </footer>
    </div>
  );
}
