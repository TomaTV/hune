import { Nav } from '../../components/Nav';
import { Footer } from '../../components/sections/Footer';
import { repo } from '../../components/links';
import { phases, statusLabel, focus } from '../../content/roadmap';
import '../sections.css';
import './roadmap.css';

export const metadata = {
  title: 'Roadmap',
  alternates: { canonical: '/roadmap' },
  openGraph: { title: 'Roadmap | Hune', url: '/roadmap' },
  description: 'The phases of Hune and where each one stands.',
};

const Arrow = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 11.5 11.5 4.5M5.75 4.5h5.75v5.75" /></svg>
);

export default function Roadmap() {
  return (
    <div className="m-sheet r-page" id="top">
      <Nav home={false} />

      <main className="m-wrap">
        <header className="r-head">
          <p className="m-kicker">Roadmap</p>
          <h1 className="m-title">Where Hune is going.</h1>
          <p className="m-lede">
            Four phases. Each one ends with something that can be shown in public. The work happens in the open,
            on <a href={repo}>GitHub</a>.
          </p>
          <p className="r-focus"><span>Current focus</span>{focus}</p>
        </header>

        {/* The same rail as "Where it stands" on the home page, with each phase's outcome and what it holds. No dates. */}
        <ol className="m-tl m-tl-full" aria-label="The phases">
          {phases.map((p) => (
            <li key={p.n} data-status={p.status}>
              <span className="m-tl-node" aria-hidden="true" />
              <p className="m-tl-meta">
                <span>0{p.n}</span>
                <span>{statusLabel[p.status]}</span>
              </p>
              <h2>{p.name}</h2>
              <p className="m-tl-sum">{p.outcome}</p>
              <ul className="m-tl-items">
                {p.items.map((it) => <li key={it}>{it}</li>)}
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
