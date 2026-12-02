const spec = [
  ['language', 'Rust'],
  ['engine', 'Servo, pinned version'],
  ['fallback', 'WebView2, per site (Windows)'],
  ['blocking', 'adblock-rust, native'],
  ['your data', 'on the device'],
  ['status', 'pre-alpha · phase 1'],
];

export function Hood() {
  return (
    <section className="s-hood" id="engine">
      <div className="s-wrap">
        <div className="s-hood-grid">
          <div className="s-copy">
            <p className="s-eyebrow s-rv">Under the hood</p>
            <h2 className="s-h2 s-rv">Rust, from the engine to&nbsp;the&nbsp;tabs.</h2>
            <p className="s-body s-rv">
              Hune embeds Servo, the independent engine written in Rust. Only one crate talks to it; the rest of
              Hune speaks to that layer through its own interfaces, which is how the WebView2 fallback sits
              behind the same door. The interface itself is HTML and CSS, drawn by Servo.
            </p>
            <a className="s-ghlink s-rv" href="https://github.com/TomaTV/hune">
              <span className="s-mono">github.com/TomaTV/hune</span>
              <span aria-hidden="true">→</span>
            </a>
          </div>

          <div className="s-arch s-rv" role="img" aria-label="Hune's layers: the interface and the core talk to one engine layer, which drives Servo by default and WebView2 for some sites.">
            <div className="s-arch-node s-arch-ui"><span>Interface</span><em>HTML and CSS</em></div>
            <span className="s-arch-link" />
            <div className="s-arch-node"><span>Hune core</span><em>tabs, sleep, import, blocking</em></div>
            <span className="s-arch-link" />
            <div className="s-arch-node s-arch-layer"><span>Engine layer</span><em>the only crate that knows Servo</em></div>
            <div className="s-arch-fork">
              <svg viewBox="0 0 200 40" preserveAspectRatio="none" aria-hidden="true">
                <path d="M100 0 C 100 22, 50 18, 50 40" />
                <path d="M100 0 C 100 22, 150 18, 150 40" />
              </svg>
            </div>
            <div className="s-arch-pair">
              <div className="s-arch-node s-arch-servo"><span>Servo</span><em>by default</em></div>
              <div className="s-arch-node s-arch-wv"><span>WebView2</span><em>per site</em></div>
            </div>
          </div>
        </div>

        <dl className="s-spec s-rv">
          {spec.map(([k, v]) => (
            <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
          ))}
        </dl>
      </div>
    </section>
  );
}
