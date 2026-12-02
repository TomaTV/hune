const sleepTabs = [
  { name: 'Mail', glyph: 'M', state: 'Active', mem: 0.72, cls: 's-live' },
  { name: 'Docs', glyph: 'D', state: 'Hidden · throttled', mem: 0.5, cls: 's-dim' },
];

const requests = [
  ['ad server', 'script'],
  ['tracking pixel', 'image'],
  ['fingerprinting', 'script'],
  ['social widget', 'iframe'],
];

const imported = ['Bookmarks', 'History', 'Cookies', 'Passwords', 'Open tabs'];

function Tick() {
  return (
    <svg className="s-tick" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M3.5 8.4 6.6 11.2 12.5 4.8" />
    </svg>
  );
}

export function Bento() {
  return (
    <section className="s-section s-bento-sec" id="daily">
      <div className="s-wrap">
        <div className="s-head">
          <p className="s-eyebrow s-rv">Made for every day</p>
          <h2 className="s-h2 s-rv">Light on your machine. Quiet about you.</h2>
        </div>

        <div className="s-bento">
          <article className="s-card s-spot s-tint-sand s-sleep s-rv">
            <div className="s-card-text">
              <p className="s-kicker">Light by design</p>
              <h3 className="s-h3">Tabs that fall asleep</h3>
              <p className="s-body">
                Restoring a session loads only the tab you are on. Hidden tabs are throttled, and the ones you
                leave alone fall asleep and give their memory back. Come back, and the scroll position and
                anything you typed in a form are still there.
              </p>
            </div>
            <div className="s-stage" aria-hidden="true">
              {sleepTabs.map((t) => (
                <div key={t.name} className={`s-srow ${t.cls}`}>
                  <span className="s-fav">{t.glyph}</span>
                  <span className="s-srow-name">{t.name}<em>{t.state}</em></span>
                  <span className="s-mem"><i style={{ transform: `scaleX(${t.mem})` }} /></span>
                </div>
              ))}
              <div className="s-srow s-zz">
                <span className="s-fav">R<span className="s-moon" /></span>
                <span className="s-srow-name">Recipes
                  <span className="s-states">
                    <em className="s-state-a">Hidden · throttled</em>
                    <em className="s-state-b">Asleep · memory returned</em>
                    <em className="s-state-c">Awake · scroll and form kept</em>
                  </span>
                </span>
                <span className="s-mem"><i style={{ transform: 'scaleX(.62)' }} /></span>
              </div>
            </div>
          </article>

          <article className="s-card s-spot s-tint-rose s-shield s-rv">
            <div className="s-card-text">
              <p className="s-kicker">Private by default</p>
              <h3 className="s-h3">Blocked before it loads</h3>
              <p className="s-body">
                Ad and tracker blocking is built in, with adblock-rust, the engine behind Brave&rsquo;s blocker.
                There is no extension to install.
              </p>
            </div>
            <div className="s-stage" aria-hidden="true">
              <p className="s-counter"><span className="s-count">38</span><span>requests blocked on this page</span></p>
              <ul className="s-reqs">
                {requests.map(([what, kind]) => (
                  <li key={what} className="s-req">
                    <span className="s-req-name">{what}<span className="s-strike" /></span>
                    <span className="s-req-kind">{kind}</span>
                    <span className="s-verdict">blocked</span>
                  </li>
                ))}
              </ul>
            </div>
          </article>

          <article className="s-card s-spot s-tint-sage s-import s-rv">
            <div className="s-card-text">
              <p className="s-kicker">Switching costs nothing</p>
              <h3 className="s-h3">Bring your old browser along</h3>
              <p className="s-body">
                One import from Firefox brings everything over. From Chromium browsers, Hune takes bookmarks,
                history, and passwords through a CSV export.
              </p>
            </div>
            <div className="s-stage" aria-hidden="true">
              <div className="s-source"><span className="s-chip s-chip-on">Firefox</span><span className="s-chip">Chromium</span></div>
              <ul className="s-check">
                {imported.map((it) => <li key={it}><Tick />{it}</li>)}
              </ul>
              <span className="s-progress"><i /></span>
            </div>
          </article>

          <article className="s-card s-spot s-local s-rv">
            <div className="s-card-text">
              <p className="s-kicker">Stays on the device</p>
              <h3 className="s-h3">No account to make. No sync service.</h3>
              <p className="s-body">
                History, passwords and cookies live on your computer. There is no Hune cloud to sign in to.
              </p>
            </div>
            <div className="s-stage s-device" aria-hidden="true">
              <div className="s-laptop">
                <span className="s-laptop-screen">
                  <span>history</span><span>passwords</span><span>cookies</span>
                </span>
                <span className="s-laptop-base" />
              </div>
              <span className="s-nocloud">your computer only</span>
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}
