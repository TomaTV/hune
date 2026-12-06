import { Nav } from '../../components/Nav';
import { Footer } from '../../components/sections/Footer';
import { releases, commitUrl } from '../../content/roadmap';
import '../sections.css';
import '../roadmap/roadmap.css';

export const metadata = {
  title: 'Release notes',
  alternates: { canonical: '/changelog' },
  openGraph: { title: 'Release notes | Hune', url: '/changelog' },
  description: 'What has changed in Hune so far, in plain words.',
};

const fmt = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

const Arrow = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 11.5 11.5 4.5M5.75 4.5h5.75v5.75" /></svg>
);

export default function Changelog() {
  return (
    <div className="m-sheet r-page" id="top">
      <Nav home={false} />

      <main className="m-wrap">
        <header className="r-head">
          <p className="m-kicker">Release notes</p>
          <h1 className="m-title">What has changed.</h1>
          <p className="m-lede">
            Newest first, in plain words. For what comes next, see the <a href="/roadmap">roadmap</a>.
          </p>
        </header>

        <div className="r-notes">
          {[...new Set(releases.map((r) => r.milestone))].map((m) => (
            <section key={m} className="r-group" aria-labelledby={`m-${m}`}>
              <h2 className="r-group-title" id={`m-${m}`}>{m}</h2>
              {releases.filter((r) => r.milestone === m).map((r) => (
                <article key={r.title} className="r-note">
                  <time dateTime={r.date}>{fmt(r.date)}</time>
                  <div>
                    <h3>{r.title}</h3>
                    <p>{r.summary}</p>
                    <ul>{r.points.map((pt) => <li key={pt}>{pt}</li>)}</ul>
                    {r.sha && <a className="r-commit" href={commitUrl(r.sha)}>View on GitHub<Arrow /></a>}
                  </div>
                </article>
              ))}
            </section>
          ))}
        </div>
      </main>

      <Footer home={false} />
    </div>
  );
}
