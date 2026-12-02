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

        {/* The five phases side by side, like on the home page: one segment of the track each, filled as far as it has gone */}
        <ol className="r-phases">
          {phases.map((p) => (
            <li key={p.n} className="r-phase" data-status={p.status}>
              <p className="r-meta">
                <span>0{p.n}</span>
                <span>{statusLabel[p.status]}</span>
                {p.progress > 0 && <span className="r-pct">{p.progress} %</span>}
              </p>
              <span className="r-bar" role="img" aria-label={`${p.progress} percent done`}>
                <i style={{ width: `${p.progress}%` }} />
                {p.status === 'now' && <b style={{ left: `${p.progress}%` }}>Now</b>}
              </span>
              <h2>{p.name}</h2>
              <p className="r-outcome">{p.outcome}</p>
              <ul>
                {p.items.map((it) => (
                  <li key={it} data-done={p.done.includes(it)}>
                    <span className="r-check" aria-hidden="true" />
                    {it}
                    {p.done.includes(it) && <span className="sr-only"> (done)</span>}
                  </li>
                ))}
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
