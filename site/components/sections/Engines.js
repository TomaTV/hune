const tabs = [
  { name: 'Reading list', glyph: 'R', engine: 'sv' },
  { name: 'Team call', glyph: 'T', engine: 'wv' },
  { name: 'Spreadsheet', glyph: 'S', engine: 'wv', docs: true },
  { name: 'Servo blog', glyph: 'B', engine: 'sv' },
];

function Badge({ engine }) {
  return engine === 'sv'
    ? <span className="s-badge s-badge-sv">Servo</span>
    : <span className="s-badge s-badge-wv">WebView2</span>;
}

export function Engines() {
  return (
    <section className="s-section s-engines" id="engines">
      <div className="s-wrap s-split">
        <div className="s-copy">
          <p className="s-eyebrow s-rv">Two engines, one window</p>
          <h2 className="s-h2 s-rv">Servo first. A&nbsp;fallback where it still falls short.</h2>
          <p className="s-body s-rv">
            Hune opens the web with Servo. The few sites that need more, like video calls, DRM or your bank,
            open with WebView2 in the same window. Every tab shows which engine drew it, and one click sends
            a site back to Servo to try again.
          </p>
          <ul className="s-points s-rv">
            <li><span className="s-dot" />A per-site routing list you can read and edit</li>
            <li><span className="s-dot" />An engine badge on every tab</li>
            <li><span className="s-dot" />The list gets shorter as Servo improves</li>
          </ul>
        </div>

        <div className="s-engines-demo s-rv" aria-hidden="true">
          <div className="s-window">
            <div className="s-window-bar">
              <span className="s-nav-btns"><i /><i /></span>
              <span className="s-address"><span className="s-lock" />sheets.example/q4-budget</span>
              <span className="s-win-ctl"><i /><i /><i /></span>
            </div>
            <div className="s-window-body">
              <ul className="s-tabs">
                {tabs.map((t) => (
                  <li key={t.name} className={`s-tab${t.docs ? ' s-tab-docs s-tab-on' : ''}`}>
                    <span className="s-fav">{t.glyph}</span>
                    <span className="s-tab-name">{t.name}</span>
                    <span className="s-badge-slot">
                      <Badge engine={t.engine} />
                      {t.docs && <Badge engine="sv" />}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="s-page">
                <span className="s-sk s-sk-title" />
                <span className="s-sk" />
                <span className="s-sk s-sk-short" />
                <div className="s-grid-sk">{Array.from({ length: 12 }, (_, i) => <i key={i} />)}</div>
                <div className="s-toast">
                  <span>Drawn by WebView2</span>
                  <span className="s-try">Try with Servo</span>
                </div>
              </div>
            </div>
          </div>

          <div className="s-route">
            <p className="s-route-head"><span>Routing list</span><span><b className="s-route-count">3</b> sites</span></p>
            <div className="s-route-row"><div><span>call.example</span><span>WebView2</span></div></div>
            <div className="s-route-row"><div><span>bank.example</span><span>WebView2</span></div></div>
            <div className="s-route-row s-route-docs"><div><span>sheets.example</span><span>WebView2</span></div></div>
          </div>
        </div>
      </div>
    </section>
  );
}
