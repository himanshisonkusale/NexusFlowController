import { useState } from "react";
import { createToken, sendRequest } from "../api.js";
import Bucket from "./Bucket.jsx";

const TIERS = [
  { id: "anonymous", name: "Anonymous", rate: "5 / min" },
  { id: "premium", name: "Premium", rate: "100 / min" },
];
const BURST = 10;
const LOG_SIZE = 8;

const kind = (status) => (status === 200 ? "ok" : status === 429 ? "limited" : "error");

export default function RequestBench() {
  const [tier, setTier] = useState("anonymous");
  const [token, setToken] = useState("");
  const [response, setResponse] = useState(null);
  const [quota, setQuota] = useState(null);
  const [log, setLog] = useState([]);
  const [busy, setBusy] = useState(false);

  const pickTier = (next) => {
    setTier(next);
    setToken("");
    setQuota(null);
  };

  const generate = async () => {
    setBusy(true);
    const result = await createToken(tier);
    if (result.token) {
      setToken(result.token);
      setQuota(null);
      setResponse(null);
    } else {
      setResponse(result.error);
    }
    setBusy(false);
  };

  const send = async (count) => {
    setBusy(true);
    for (let i = 0; i < count; i += 1) {
      const result = await sendRequest(token);
      setResponse(result);
      if (result.quota) setQuota(result.quota);
      setLog((entries) => [{ ...result, key: `${Date.now()}-${i}` }, ...entries].slice(0, LOG_SIZE));
    }
    setBusy(false);
  };

  return (
    <section className="panel bench" aria-labelledby="bench-title">
      <div className="panel-head">
        <h2 id="bench-title">Request bench</h2>
        <p>Spend a real quota against <code>/api/data</code></p>
      </div>

      <fieldset className="tiers" disabled={busy}>
        <legend>Tier</legend>
        {TIERS.map((t) => (
          <label key={t.id} className={tier === t.id ? "selected" : ""}>
            <input type="radio" name="tier" value={t.id} checked={tier === t.id} onChange={() => pickTier(t.id)} />
            <span>{t.name}</span>
            <small>{t.rate}</small>
          </label>
        ))}
      </fieldset>

      <div className="credential">
        {token ? (
          <p>
            <span className="tag">{tier === "premium" ? "Premium" : "Anonymous"} token</span>
            <code>{token.slice(0, 28)}…</code>
          </p>
        ) : (
          <p className="hint">No token. Requests are sent anonymously and limited by IP.</p>
        )}
        <button type="button" onClick={generate} disabled={busy}>
          {token ? "New token" : "Generate token"}
        </button>
      </div>

      <Bucket quota={quota} />

      <div className="actions">
        <button type="button" className="primary" onClick={() => send(1)} disabled={busy}>
          Send request
        </button>
        <button type="button" onClick={() => send(BURST)} disabled={busy}>
          Burst ×{BURST}
        </button>
      </div>

      <div aria-live="polite">
        {response && (
          <div className={`response response-${kind(response.status)}`}>
            <p>
              <strong>{response.status}</strong>
              <span>
                {response.status === 200 ? "Allowed" : response.status === 429 ? "Rate limited" : "Not completed"}
                {response.ms !== null && response.ms !== undefined ? ` · ${response.ms} ms` : ""}
              </span>
            </p>
            {response.data && <pre>{JSON.stringify(response.data, null, 2)}</pre>}
          </div>
        )}
      </div>

      {log.length > 0 && (
        <ol className="log" aria-label="Recent requests, newest first">
          {log.map((entry) => (
            <li key={entry.key}>
              <span className={`status status-${kind(entry.status)}`}>{entry.status}</span>
              <span>{entry.data?.node ?? (entry.status === 429 ? "limit reached" : "no node")}</span>
              <span>{entry.quota ? `${entry.quota.remaining} left` : ""}</span>
              <span>{entry.ms === null ? "" : `${entry.ms} ms`}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
