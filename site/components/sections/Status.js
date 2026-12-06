import { phases, statusLabel } from '../../content/roadmap';

// Where it stands: the phases along one rail, a node for each (filled when done, lit when started, hollow when planned)
export function Status() {
  return (
    <section className="m-status m-wrap" aria-labelledby="status-title">
      <p className="m-kicker">Where it stands</p>
      <h2 className="m-title" id="status-title">Early, and in the open.</h2>
      <p className="m-lede m-status-lede">
        Hune already runs on Gecko with its own interface. The interface has been redesigned, v0.9 is fixing what real use turned up, and v1.0, the first signed Windows build, comes next. No public build exists yet.
      </p>
      <p className="m-note m-status-note">Pre-alpha. Built in the open.</p>

      <ol className="m-tl">
        {phases.map((p) => (
          <li key={p.n} data-status={p.status}>
            <span className="m-tl-node" aria-hidden="true" />
            <p className="m-tl-meta">
              <span>0{p.n}</span>
              <span>{statusLabel[p.status]}</span>
            </p>
            <h3>{p.homeName || p.name}</h3>
            <p className="m-tl-sum">{p.homeSummary || p.summary}</p>
          </li>
        ))}
      </ol>

      <a className="m-status-more" href="/roadmap">
        The full roadmap
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h10M9 4l4 4-4 4" /></svg>
      </a>
    </section>
  );
}
