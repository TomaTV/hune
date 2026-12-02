export function Manifesto() {
  return (
    <section className="m-manifesto m-wrap" id="why">
      <p className="m-kicker">Why Hune</p>
      <p className="m-statement">
        A browser should weigh almost nothing. Hune is being built in Rust on Servo, an independent engine,
        to open pages fast, let idle tabs sleep, block trackers before they load, and keep what you do
        on your machine.
      </p>
    </section>
  );
}
