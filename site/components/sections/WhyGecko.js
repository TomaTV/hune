// What Servo could not do rides one wind line, passes the short fork where Servo ends, and carries on to Gecko.
// Pure CSS loop on transforms and opacity (compositor only), paused off screen by Motion.js, still under reduced motion.
// Each chip rides a zero-width point, so its centre (not its edge) follows the line at every width.
const needs = [
  ['Adaptive video', '30%'],
  ['Calls', '46%'],
  ['DRM', '62%'],
];

export function WhyGecko() {
  return (
    <section className="m-engines" id="engines">
      <div className="m-wrap m-engines-head">
        <p className="m-kicker">Why Gecko</p>
        <h2 className="m-title">Started on Servo. Runs on Gecko.</h2>
        <p className="m-lede">
          Servo, the engine Hune began on, cannot yet play adaptive video, hold calls or play DRM. Hune moved to
          Gecko, the engine behind Firefox, and put its own interface on top. DRM stays off until you turn it on.
        </p>
      </div>

      <div className="m-flow" aria-hidden="true">
        <svg className="m-flow-lines" viewBox="0 0 100 100" preserveAspectRatio="none">
          <path d="M0 35 L76 35" />
          <path d="M32 35 C 36 35, 36 75, 40 75 L76 75" />
        </svg>
        <span className="m-flow-end m-flow-servo"><i>S</i><b>Servo</b></span>
        <span className="m-flow-end m-flow-gecko"><i>G</i><b>Gecko</b></span>
        {needs.map(([name, rest], i) => (
          <span key={name} className="m-rider" data-n={i} style={{ '--i': i, '--rest': rest }}>
            <span className="m-chip">
              <i className="m-chip-dot" />
              <span className="m-chip-badge">G</span>
              {name}
            </span>
          </span>
        ))}
      </div>
    </section>
  );
}
