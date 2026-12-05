const format = (n) => n.toLocaleString("en-US");

/** Cluster-wide figures since each node started. */
export default function Ledger({ stats, known }) {
  const show = (value) => (known ? value : "–");
  const share = stats.total ? (stats.allowed / stats.total) * 100 : 0;

  return (
    <section className="ledger" aria-label="Cluster totals">
      <dl>
        <div>
          <dt>Requests</dt>
          <dd>{show(format(stats.total))}</dd>
        </div>
        <div>
          <dt><i className="key key-allowed" />Allowed</dt>
          <dd>{show(format(stats.allowed))}</dd>
        </div>
        <div>
          <dt><i className="key key-blocked" />Blocked</dt>
          <dd>{show(format(stats.blocked))}</dd>
        </div>
        <div>
          <dt>Block rate</dt>
          <dd>{show(`${stats.blockRate}%`)}</dd>
        </div>
      </dl>
      <div className="split" aria-hidden="true">
        {known && stats.total > 0 && (
          <>
            <span className="split-allowed" style={{ flexGrow: share }} />
            <span className="split-blocked" style={{ flexGrow: 100 - share }} />
          </>
        )}
      </div>
    </section>
  );
}
