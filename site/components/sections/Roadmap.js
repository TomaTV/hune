const phases = [
  { n: '01', t: 'Prototype', d: 'One window, Servo, an address bar, tabs, and the transparency test.' },
  { n: '02', t: 'Identity', d: 'The interface designed end to end, and a first public build.' },
  { n: '03', t: 'Daily use', d: 'Firefox import, ad blocking, tab sleeping, keyboard shortcuts.' },
  { n: '04', t: 'Two engines', d: 'The WebView2 fallback, its routing list and the engine badge.' },
  { n: '05', t: 'Extensions', d: 'Mods first, then a subset of WebExtensions.' },
];

export function Roadmap() {
  return (
    <section className="s-section s-road" id="roadmap">
      <div className="s-wrap">
        <div className="s-head s-head-center">
          <p className="s-eyebrow s-rv">Roadmap</p>
          <h2 className="s-h2 s-rv">Five phases. Each one ends with something&nbsp;to&nbsp;show.</h2>
        </div>

        <div className="s-road-track">
          <span className="s-track" aria-hidden="true"><i className="s-track-fill" /></span>
          <ol className="s-phases">
          {phases.map((p, i) => (
            <li key={p.n} className={`s-phase s-rv${i === 0 ? ' s-now' : ''}`}>
              <span className="s-phase-dot" aria-hidden="true" />
              <span className="s-phase-n">
                Phase {p.n}
                {i === 0 && <b className="s-now-tag">now</b>}
              </span>
              <h3 className="s-phase-t">{p.t}</h3>
              <p className="s-phase-d">{p.d}</p>
            </li>
          ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
