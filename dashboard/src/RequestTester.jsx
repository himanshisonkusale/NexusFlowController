import { useState } from "react";
import { panel, heading } from "./styles.js";

async function call(path, options) {
  try {
    const res = await fetch(path, options);
    const data = await res.json().catch(() => null);
    return { status: res.status, data };
  } catch {
    return { status: "NETWORK ERROR", data: null };
  }
}

export default function RequestTester() {
  const [tier, setTier] = useState("anonymous");
  const [token, setToken] = useState("");
  const [response, setResponse] = useState(null);

  const generateToken = async () => {
    const res = await call("/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tier }),
    });
    if (res.status === 200) setToken(res.data.token);
    else if (res.status === 403) {
      setResponse({ status: 403, data: { message: "Public token creation is disabled on this server. Anonymous requests still work." } });
    } else setResponse(res);
  };

  const sendRequest = async () => {
    const headers = token ? { Authorization: `Bearer ${token}` } : {};
    setResponse(await call("/api/data", { headers }));
  };

  const ok = response?.status === 200;
  const color = ok ? "#00ff88" : "#ff4444";

  return (
    <div style={panel}>
      <h2 style={heading}>🧪 REQUEST TESTER</h2>

      <div style={{ display: "flex", gap: 10, marginBottom: 15, flexWrap: "wrap" }}>
        <select
          aria-label="Tier"
          value={tier}
          onChange={(e) => { setTier(e.target.value); setToken(""); }}
          style={{ background: "#1a1a2e", color: "white", padding: "10px 15px", borderRadius: 8, border: "1px solid #333", cursor: "pointer" }}
        >
          <option value="anonymous">👤 Anonymous (5 req/min)</option>
          <option value="premium">⭐ Premium (100 req/min)</option>
        </select>

        <button onClick={generateToken} style={{ background: "transparent", color: "#ffaa00", padding: "10px 20px", borderRadius: 8, border: "1px solid #ffaa00", cursor: "pointer" }}>
          🔑 GENERATE TOKEN
        </button>

        <button onClick={sendRequest} style={{ background: "linear-gradient(135deg, #00ff88, #00cc66)", color: "black", padding: "10px 25px", borderRadius: 8, border: "none", cursor: "pointer", fontWeight: "bold" }}>
          ▶ SEND REQUEST
        </button>
      </div>

      {token && (
        <div style={{ background: "#080810", padding: "10px 15px", borderRadius: 8, marginBottom: 15, border: "1px solid #333", fontSize: "0.75rem" }}>
          <span style={{ color: "#777" }}>🔑 TOKEN: </span>
          <span style={{ color: "#ffaa00" }}>{token.substring(0, 30)}...</span>
          <span style={{ color: "#00ff88", marginLeft: 10 }}>● {tier.toUpperCase()}</span>
        </div>
      )}

      {response && (
        <div style={{ background: "#080810", padding: 20, borderRadius: 8, border: `1px solid ${color}44` }}>
          <div style={{ color, fontWeight: "bold", fontSize: "1.1rem", marginBottom: 10 }}>
            {ok ? "✅" : "🚫"} STATUS: {response.status}
          </div>
          <pre style={{ color: "#999", margin: 0, fontSize: "0.85rem", whiteSpace: "pre-wrap" }}>
            {JSON.stringify(response.data, null, 2)}
          </pre>
        </div>
      )}
    </div>
  );
}
