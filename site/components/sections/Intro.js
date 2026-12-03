export function Intro() {
  return (
    <section className="s-intro" id="features">
      <svg className="s-gust" viewBox="0 0 1200 160" preserveAspectRatio="none" aria-hidden="true">
        <path d="M-20 92 C 220 40, 420 140, 640 86 S 1000 30, 1220 70" />
        <path d="M-20 120 C 260 90, 500 150, 760 112 S 1060 84, 1220 104" />
      </svg>
      <div className="s-wrap">
        <p className="s-eyebrow s-rv">Why Hune</p>
        <p className="s-statement">
          Hune is a desktop browser built on Gecko, the engine behind Firefox, with an interface of its own.
          The interface stays quiet, the tabs stay light, and what you do on the web stays on your machine.
        </p>
      </div>
    </section>
  );
}
