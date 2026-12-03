import { phases, statusLabel } from '../../content/roadmap';

// Where it stands: the five phases side by side, each with how much of it is done; today is marked
export function Status() {
  return (
    <section className="m-status m-wrap" aria-labelledby="status-title">
      <p className="m-kicker">Where it stands</p>
      <h2 className="m-title" id="status-title">Early, and in the open.</h2>
      <p className="m-lede m-status-lede">
        Hune already runs on Gecko with its own interface. A Windows build is made and checked automatically; what comes before the first public build is testing it by hand.
      </p>

      <ol className="m-tl">
        {phases.map((p) => (
          <li key={p.n} data-status={p.status}>
            <p className="m-tl-meta">
              <span>0{p.n}</span>
              <span>{statusLabel[p.status]}</span>
              {p.progress > 0 && <span className="m-tl-pct">{p.progress} %</span>}
            </p>
            <span className="m-tl-bar" role="img" aria-label={`${p.name}: ${p.progress} percent done`}>
              <i style={{ width: `${p.progress}%` }} />
              {p.status === 'now' && <b className="m-tl-here" style={{ left: `${p.progress}%` }}>Now</b>}
            </span>
            <h3>{p.name}</h3>
            <p className="m-tl-sum">{p.summary}</p>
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
