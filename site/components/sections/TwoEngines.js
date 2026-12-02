// Sites ride one wind line. At a short fork most keep straight on to Servo; the odd one turns off to WebView2.
// Pure CSS loop on transforms and opacity (compositor only), paused off screen by Motion.js, still under reduced motion.
// Each site rides a zero-width point, so its centre (not its edge) follows the line at every width.
const sites = [
  ['News', 'S', '8%'],
  ['Docs', 'S', '20%'],
  ['Video call', 'W', '58%'],
  ['Wiki', 'S', '46%'],
  ['Recipes', 'S', '60%'],
  ['A blog', 'S', '32%'],
];

export function TwoEngines() {
  return (
    <section className="m-engines" id="engines">
      <div className="m-wrap m-engines-head">
        <p className="m-kicker">Two engines</p>
        <h2 className="m-title">Servo first. WebView2 when a site needs it.</h2>
        <p className="m-lede">
          Hune will open pages in Servo first. Sites it can’t run yet, like video calls, will open in WebView2,
          in the same window. Every tab will show its engine, and the list gets shorter as Servo grows.
        </p>
      </div>

      <div className="m-flow" aria-hidden="true">
        <svg className="m-flow-lines" viewBox="0 0 100 100" preserveAspectRatio="none">
          <path d="M0 35 L76 35" />
          <path d="M32 35 C 36 35, 36 75, 40 75 L76 75" />
        </svg>
        <span className="m-flow-end m-flow-servo"><i>S</i><b>Servo</b></span>
        <span className="m-flow-end m-flow-webview"><i>W</i><b>WebView2</b></span>
        {sites.map(([name, engine, rest], i) => (
          <span key={name} className="m-rider" data-engine={engine} data-alt={i % 2 === 1} style={{ '--i': i, '--rest': rest }}>
            <span className="m-chip">
              <i className="m-chip-dot" />
              <span className="m-chip-badge">{engine}</span>
              {name}
            </span>
          </span>
        ))}
      </div>
    </section>
  );
}
