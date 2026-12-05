import { formatUptime } from "../stats.js";

const STATE = { UP: "Up", DOWN: "Unreachable", CHECKING: "Checking", "NO STATS": "Stats off" };

function Wire({ state, busy }) {
  return <span className={`wire wire-${state}${busy ? " wire-busy" : ""}`} aria-hidden="true" />;
}

function Lane({ node }) {
  const up = node.status === "UP";
  const recent = node.recent.allowed + node.recent.blocked;
  const total = up ? node.allowed + node.blocked : 0;
  const inbound = node.status === "DOWN" ? "broken" : up ? "live" : "idle";
  const toRedis = !up ? "idle" : node.redis === "up" ? "live" : "broken";

  return (
    <li className={`lane lane-${node.status.replace(" ", "-").toLowerCase()}`}>
      <Wire state={inbound} busy={recent > 0} />
      <article className="node">
        <header>
          <h3>{node.id}</h3>
          <span className="state">{STATE[node.status]}</span>
        </header>
        {up ? (
          <>
            <div className="meter" role="img" aria-label={`${node.allowed} allowed, ${node.blocked} blocked`}>
              {total > 0 && (
                <>
                  <span className="split-allowed" style={{ flexGrow: node.allowed }} />
                  <span className="split-blocked" style={{ flexGrow: node.blocked }} />
                </>
              )}
            </div>
            <p className="facts">
              <span>{total.toLocaleString("en-US")} served</span>
              <span>up {formatUptime(node.uptime)}</span>
              <span className={node.circuit === "CLOSED" ? "" : "alert"}>
                circuit {node.circuit.toLowerCase().replace("_", "-")}
              </span>
              <span className={node.redis === "up" ? "" : "alert"}>redis {node.redis}</span>
            </p>
          </>
        ) : (
          <p className="facts">
            <span>
              {node.status === "NO STATS" ? "Set PUBLIC_STATS=true to see this node" : "Waiting for a response"}
            </span>
          </p>
        )}
      </article>
      <Wire state={toRedis} busy={recent > 0} />
    </li>
  );
}

/** The request path as it really is: clients, load balancer, nodes, shared store. */
export default function FlowMap({ nodes }) {
  const up = nodes.filter((n) => n.status === "UP");
  const store = !up.length ? "idle" : up.every((n) => n.redis === "up") ? "ok" : "bad";

  return (
    <section className="panel" aria-labelledby="flow-title">
      <div className="panel-head">
        <h2 id="flow-title">Request path</h2>
        <p>Lines move while a node is taking traffic</p>
      </div>
      <div className="flow">
        <div className="terminal">
          <strong>Nginx</strong>
          <span>round robin</span>
        </div>
        <ul className="lanes">
          {nodes.map((node) => (
            <Lane key={node.id} node={node} />
          ))}
        </ul>
        <div className={`terminal terminal-${store}`}>
          <strong>Redis</strong>
          <span>{store === "ok" ? "shared quota" : store === "bad" ? "degraded" : "unknown"}</span>
        </div>
      </div>
    </section>
  );
}
