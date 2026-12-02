import { Nav } from '../../components/Nav';
import { Footer } from '../../components/sections/Footer';
import { repo } from '../../components/links';
import { phases, statusLabel, focus } from '../../content/roadmap';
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

const now = phases.find((p) => p.status === 'now');

// An item is done, next (in the phase being worked on or up next) or planned
const itemState = (p, it) => (p.done.includes(it) ? 'done' : p.status === 'now' || p.status === 'next' ? 'next' : 'planned');
const itemLabel = { done: 'Done', next: 'Next', planned: 'Planned' };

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
            {now && <p className="r-focus-meta">Phase 0{now.n}, {now.name}: {now.progress} % done</p>}
          </div>
        </header>

        <ul className="r-legend" aria-label="Legend">
          {Object.entries(itemLabel).map(([k, label]) => (
            <li key={k} data-state={k}><span className="r-check" aria-hidden="true" />{label}</li>
          ))}
        </ul>

        {/* The timeline: one stop per phase on a line down the page; the line under a phase fills as far as it has gone */}
        <ol className="r-line">
          {phases.map((p) => (
            <li key={p.n} className="r-stop" data-status={p.status} style={{ '--p': `${p.progress}%` }}>
              <span className="r-dot" aria-hidden="true" />
              <div className="r-stop-head">
                <p className="r-meta">
                  <span>0{p.n}</span>
                  <span>{statusLabel[p.status]}</span>
                  {p.progress > 0 && <span>{p.progress} %</span>}
                  {p.status === 'now' && <b className="r-now">Now</b>}
                </p>
                <h2>{p.name}</h2>
                <p className="r-outcome">{p.outcome}</p>
              </div>
              <ul className="r-todo">
                {p.items.map((it) => {
                  const s = itemState(p, it);
                  return (
                    <li key={it} data-state={s}>
                      <span className="r-check" aria-hidden="true" />
                      {it}
                      <span className="sr-only"> ({itemLabel[s]})</span>
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ol>

        <a className="r-all" href="/changelog">Release notes<Arrow /></a>
      </main>

      <Footer home={false} />
    </div>
  );
}
