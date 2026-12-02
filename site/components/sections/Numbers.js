const facts = [
  { n: 1, unit: 'tab', d: 'loaded when a session comes back. The others wait until you open them.' },
  { n: 2, unit: 'engines', d: 'in one window: Servo by default, WebView2 for the few sites that need it.' },
  { n: 0, unit: 'accounts', d: 'to create. History, passwords and cookies stay on the device.' },
];

export function Numbers() {
  return (
    <section className="m-numbers" id="numbers">
      <div className="m-wrap">
        <p className="m-kicker">By design</p>
        <ul className="m-facts">
          {facts.map((f) => (
            <li key={f.unit} className="m-fact">
              <span className="m-figure"><b className="m-n" data-to={f.n}>{f.n}</b><span>{f.unit}</span></span>
              <p>{f.d}</p>
            </li>
          ))}
        </ul>
        <p className="m-note">Speed and memory figures will come with phase 1, once they are measured.</p>
      </div>
    </section>
  );
}
