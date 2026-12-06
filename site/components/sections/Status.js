import { phases, statusLabel } from '../../content/roadmap';

const Arrow = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h10M9 4l4 4-4 4" /></svg>
);

// Where it stands: the phases along one rail, in the page grid. Each step has a dot on the rail, its state under it,
// then a card (sand when done, ink when in progress, an outline when next). The rail fills up to the current
// step as the section scrolls in (Motion.js). On a phone the steps scroll sideways inside the section.
export function Status() {
  return (
    <section className="m-road m-wrap" aria-labelledby="status-title">
      <p className="m-kicker">Where it stands</p>
      <h2 className="m-title" id="status-title">Pre-alpha, and close to a first build.</h2>
      <p className="m-lede m-road-lede">
        Hune already runs on Gecko with its own interface. v0.9 fixes what the first real-use test turned up,
        then v1.0 brings the first signed build for Windows.
      </p>

      <ol className="m-road-steps">
        {phases.map((p) => (
          <li key={p.n} className="m-road-step" data-status={p.status}>
            <span className="m-road-rail" aria-hidden="true"><span className="m-road-fill" /></span>
            <span className="m-road-dot" aria-hidden="true" />
            <p className="m-road-state">{statusLabel[p.status]}</p>
            <div className="m-road-card">
              <h3>{p.name}</h3>
              <p className="m-road-out">{p.outcome}</p>
              <ul className="m-road-items">
                {p.items.map((it) => <li key={it}>{it}</li>)}
              </ul>
            </div>
          </li>
        ))}
      </ol>

      <p className="m-road-links">
        <a href="/roadmap">The full roadmap<Arrow /></a>
        <a href="/changelog">Release notes<Arrow /></a>
      </p>
    </section>
  );
}
