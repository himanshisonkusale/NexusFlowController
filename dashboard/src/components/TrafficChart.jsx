import { useCallback, useState } from "react";
import { HISTORY, POLL_MS } from "../useCluster.js";

const DEFAULT_WIDTH = 720;
const H = 200;
const PAD = { top: 10, right: 4, bottom: 4, left: 40 };
const GAP = 2;

/** Rounds up to 1, 2 or 5 times a power of ten, with a floor of 4. */
export function niceMax(value) {
  if (value <= 4) return 4;
  const power = 10 ** Math.floor(Math.log10(value));
  return [1, 2, 4, 5, 10].map((step) => step * power).find((candidate) => candidate >= value);
}

/** Tracks the chart's pixel width, so labels keep their size on narrow screens. */
function useWidth() {
  const [width, setWidth] = useState(DEFAULT_WIDTH);
  const ref = useCallback((element) => {
    if (!element) return undefined;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width) || DEFAULT_WIDTH));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

/** A column segment with a rounded top and a square base. */
function segment(x, y, width, height) {
  const r = Math.max(0, Math.min(3, height, width / 2));
  return `M${x} ${y + height}V${y + r}q0 ${-r} ${r} ${-r}h${width - 2 * r}q${r} 0 ${r} ${r}V${y + height}z`;
}

export default function TrafficChart({ history }) {
  const [active, setActive] = useState(null);
  const [asTable, setAsTable] = useState(false);
  const [chartRef, W] = useWidth();

  const max = niceMax(Math.max(0, ...history.map((p) => p.allowed + p.blocked)));
  const plot = { w: W - PAD.left - PAD.right, h: H - PAD.top - PAD.bottom };
  const slot = plot.w / HISTORY;
  const scale = (v) => (v / max) * plot.h;
  const base = PAD.top + plot.h;
  // New points enter on the right and scroll left.
  const offset = HISTORY - history.length;
  const point = active === null ? null : history[active];
  const quiet = history.every((p) => p.allowed + p.blocked === 0);

  return (
    <section className="panel" aria-labelledby="traffic-title">
      <div className="panel-head">
        <h2 id="traffic-title">Traffic</h2>
        <p>Requests per {POLL_MS / 1000}-second poll</p>
        <ul className="legend">
          <li><i className="key key-allowed" />Allowed</li>
          <li><i className="key key-blocked" />Blocked</li>
        </ul>
        <button type="button" className="link" onClick={() => setAsTable((v) => !v)}>
          {asTable ? "Show chart" : "Show table"}
        </button>
      </div>

      {asTable ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Time</th><th>Allowed</th><th>Blocked</th></tr>
            </thead>
            <tbody>
              {[...history].reverse().map((p, i) => (
                <tr key={`${p.time}-${i}`}><td>{p.time}</td><td>{p.allowed}</td><td>{p.blocked}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="chart" ref={chartRef} onPointerLeave={() => setActive(null)}>
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Allowed and blocked requests over time">
            {[0, 0.5, 1].map((t) => (
              <g key={t}>
                <line className="grid" x1={PAD.left} x2={W - PAD.right} y1={base - t * plot.h} y2={base - t * plot.h} />
                <text x={PAD.left - 8} y={base - t * plot.h + 3} textAnchor="end">{(max * t).toLocaleString("en-US")}</text>
              </g>
            ))}
            {history.map((p, i) => {
              const x = PAD.left + (offset + i) * slot + GAP / 2;
              const width = slot - GAP * 1.5;
              const allowed = p.allowed ? Math.max(2, scale(p.allowed)) : 0;
              const blocked = p.blocked ? Math.max(2, scale(p.blocked)) : 0;
              const gap = allowed && blocked ? GAP : 0;
              return (
                <g key={`${p.time}-${i}`} className={active === i ? "column column-active" : "column"}>
                  {allowed > 0 &&
                    (blocked ? (
                      <rect className="bar-allowed" x={x} y={base - allowed} width={width} height={allowed} />
                    ) : (
                      <path className="bar-allowed" d={segment(x, base - allowed, width, allowed)} />
                    ))}
                  {blocked > 0 && <path className="bar-blocked" d={segment(x, base - allowed - gap - blocked, width, blocked)} />}
                  <rect className="hit" x={x - GAP / 2} y={PAD.top} width={slot} height={plot.h} onPointerEnter={() => setActive(i)} />
                </g>
              );
            })}
          </svg>
          {quiet && <p className="chart-empty">No traffic yet. Send a request from the bench.</p>}
          {point && (
            <div
              className="tooltip"
              style={{ left: `${((PAD.left + (offset + active + 0.5) * slot) / W) * 100}%` }}
              data-side={offset + active > HISTORY / 2 ? "left" : "right"}
            >
              <time>{point.time}</time>
              <span><i className="key key-allowed" />{point.allowed} allowed</span>
              <span><i className="key key-blocked" />{point.blocked} blocked</span>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
