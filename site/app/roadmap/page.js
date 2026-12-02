import { Nav } from '../../components/Nav';
import { Footer } from '../../components/sections/Footer';
import { repo } from '../../components/links';
import { phases, statusLabel, focus, spans, scale } from '../../content/roadmap';
import '../sections.css';
import './roadmap.css';

export const metadata = {
  title: 'Roadmap',
  alternates: { canonical: '/roadmap' },
  openGraph: { title: 'Roadmap — Hune', url: '/roadmap' },
  description: 'The five phases of Hune and where each one stands.',
};

const Arrow = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 11.5 11.5 4.5M5.75 4.5h5.75v5.75" /></svg>
);

const started = phases.filter((p) => p.status === 'now');

// Positions on the relative scale, as percentages of the chart width
const x = (u) => `${((u - scale.from) / (scale.to - scale.from)) * 100}%`;
const w = (a, b) => `${((b - a) / (scale.to - scale.from)) * 100}%`;

// The legend: what the bars show
const itemLabel = { done: 'Done', active: 'In progress', planned: 'Planned' };

export default function Roadmap() {
  return (
    <div className="m-sheet r-page" id="top">
      <Nav home={false} />

      <main className="m-wrap">
        <header className="r-head r-head-split">
          <div className="r-intro">
            <p className="m-kicker">Roadmap</p>
            <h1 className="m-title">Where Hune is going.</h1>
            <p className="m-lede">
              Five phases. Each one ends with something that can be shown in public. The work happens in the open,
              on <a href={repo}>GitHub</a>.
            </p>
          </div>
          <div className="r-focus">
            <p className="r-focus-label">Current focus</p>
            <p className="r-focus-text">{focus}</p>
            {started.length > 0 && (
              <p className="r-focus-meta">{started.map((p) => `${p.name} ${p.progress} %`).join(', ')}</p>
            )}
          </div>
        </header>

        {/* A Gantt chart in an inset card: one tinted bar per phase over a relative scale, today marked by a thin line.
            The bar carries its own label; the part already done is filled in ink (sand by night), with a copy of the label clipped to it in the inverse colour. */}
        <section className="g-card" aria-label="The five phases on a relative scale">
          <div className="g-top">
            <ul className="g-legend" aria-label="Legend">
              {Object.entries(itemLabel).map(([k, label]) => (
                <li key={k} data-state={k}><i aria-hidden="true" />{label}</li>
              ))}
            </ul>
            <p className="g-note">The order and overlap of the work, not a schedule.</p>
          </div>

          <div className="g-scroll">
            <div className="g">
              <div className="g-axis" aria-hidden="true">
                {scale.bands.map(([label, at]) => (
                  at === 0
                    ? <b key={label} className="g-now-pill" style={{ left: x(at) }}>{label}</b>
                    : <span key={label} className="g-band" style={{ left: x(at) }}>{label}</span>
                ))}
              </div>
              <span className="g-over" aria-hidden="true">
                {scale.bands.map(([label, at]) => <span key={label} className={at === 0 ? 'g-now' : 'g-guide'} style={{ left: x(at) }} />)}
              </span>
              <ol className="g-rows">
                {phases.map((p) => {
                  const [a, b] = spans[p.n];
                  return (
                    <li key={p.n} className="g-row" data-status={p.status}>
                      <span className="g-bar" style={{ left: x(a), width: w(a, b), '--p': `${p.progress}%` }}>
                        <span className="g-name"><span className="g-n">0{p.n}</span>{p.name}</span>
                        <span className="g-st">{p.progress > 0 ? `${p.progress} %` : statusLabel[p.status]}</span>
                        {p.progress > 0 && (
                          <span className="g-fill" aria-hidden="true">
                            <span className="g-name"><span className="g-n">0{p.n}</span>{p.name}</span>
                            <span className="g-st">{p.progress} %</span>
                          </span>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </div>
          </div>
        </section>

        <a className="r-all" href="/changelog">Release notes<Arrow /></a>
      </main>

      <Footer home={false} />
    </div>
  );
}
