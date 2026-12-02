// A fixed seed, so the server and the browser scatter the same grains
function grains(seed, count) {
  let a = seed;
  const rand = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return Array.from({ length: count }, () => ({ left: `${(rand() * 100).toFixed(1)}%`, top: `${(rand() * 100).toFixed(1)}%` }));
}

function Ad({ kind, label, seed }) {
  return (
    <div className={`m-ad m-ad-${kind}`}>
      <div className="m-ad-fill">
        <span>{label}</span>
      </div>
      {grains(seed, 18).map((style, i) => <b key={i} className="m-grain" style={style} />)}
      <span className="m-ad-tag">blocked</span>
    </div>
  );
}

const facts = [
  ['adblock-rust', 'Ads and trackers are blocked by Hune itself, with the library Brave uses. There is no extension to install.'],
  ['On this device', 'History, cookies and passwords stay on your machine. Hune sends them nowhere.'],
  ['No account', 'Hune has no accounts. You open it and browse.'],
];

export function Private() {
  return (
    <section className="m-private" id="private">
      <div className="m-wrap m-private-grid">
        <div className="m-private-text">
          <p className="m-kicker">Private by default</p>
          <h2 className="m-title">Ads blow away. Your data stays put.</h2>
          <dl className="m-facts-list">
            {facts.map(([k, d]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{d}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="m-clear">
          <div className="m-clear-page" aria-hidden="true">
            <Ad kind="banner" label="ad · 970 × 90" seed={3} />
            <div className="m-clear-body">
              <div className="m-clear-text">
                <i className="m-sk m-sk-kicker" />
                <i className="m-sk m-sk-title" />
                <i className="m-sk m-sk-title m-sk-short" />
                <i className="m-sk-photo" />
                <i className="m-sk" /><i className="m-sk" /><i className="m-sk m-sk-short" />
              </div>
              <div className="m-clear-side">
                <Ad kind="box" label="sponsored" seed={11} />
                <Ad kind="pixel" label="tracker" seed={19} />
                <i className="m-sk" /><i className="m-sk m-sk-short" />
              </div>
            </div>
            <svg className="m-clear-gust" viewBox="0 0 600 300" preserveAspectRatio="none">
              <path d="M-20 70 C 120 40, 220 110, 330 80 S 520 40, 620 60" />
              <path d="M-20 190 C 140 160, 260 220, 380 190 S 540 160, 620 175" />
            </svg>
          </div>
          <button type="button" className="m-replay">
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 6.5c2.5-1.6 4.6-1.6 7 0s3.8 1.4 5-.2M2 10.5c2.2-1.2 4-1.2 6 0s3.6 1.1 5.4-.4" /></svg>
            Blow them away again
          </button>
        </div>
      </div>
    </section>
  );
}
