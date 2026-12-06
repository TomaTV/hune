import { phases, statusLabel } from '../../content/roadmap';

const Arrow = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h10M9 4l4 4-4 4" /></svg>
);

// Where it stands: the phases as a track of cards. While the section is pinned, scrolling down runs the track
// to the left (Motion.js); on a phone it does the same, and with reduced motion or without JS it scrolls sideways by itself.
export function Status() {
  return (
    <section className="m-road" aria-labelledby="status-title">
      <div className="m-road-pin">
        <div className="m-wrap m-road-head">
          <p className="m-kicker">Where it stands</p>
          <h2 className="m-title" id="status-title">Pre-alpha, and close to a first build.</h2>
          <p className="m-lede">
            Hune already runs on Gecko with its own interface. v0.9 fixes what the first real-use test turned up,
            then v1.0 brings the first signed build for Windows.
          </p>
        </div>
        <div className="m-road-view">
          <ol className="m-road-track">
            {phases.map((p) => (
              <li key={p.n} className="m-road-step" data-status={p.status}>
                <p className="m-road-mark"><span className="m-road-node" aria-hidden="true" /><span>{statusLabel[p.status]}</span></p>
                <div className="m-road-card">
                  <h3>{p.name}</h3>
                  <p className="m-road-out">{p.outcome}</p>
                  <ul className="m-road-items">
                    {p.items.map((it) => <li key={it}>{it}</li>)}
                  </ul>
                </div>
              </li>
            ))}
            <li className="m-road-step m-road-end">
              <a className="m-road-more" href="/roadmap">The full roadmap<Arrow /></a>
              <a className="m-road-more m-road-more-2" href="/changelog">Release notes<Arrow /></a>
            </li>
          </ol>
        </div>
      </div>
    </section>
  );
}
