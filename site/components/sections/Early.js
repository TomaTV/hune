import { Logo } from '../Logo';

const repo = 'https://github.com/TomaTV/hune';

export function Early() {
  return (
    <section className="s-section s-early" id="early">
      <div className="s-wrap">
        <div className="s-cta s-spot s-rv">
          <Logo className="s-cta-mark" />
          <p className="s-eyebrow">Early builds</p>
          <h2 className="s-h2 s-cta-title">Watch it <span className="s-serif">take shape.</span></h2>
          <p className="s-body s-cta-body">
            Hune is in phase 1. Builds land on GitHub first: watch the repository to hear when the first one ships.
          </p>
          <div className="s-cta-actions">
            <a className="btn" href={`${repo}/subscription`}>Watch on GitHub</a>
            <a className="link" href={repo}>Read the code <span aria-hidden="true">→</span></a>
          </div>
        </div>
      </div>
    </section>
  );
}

export function Footer() {
  return (
    <footer className="s-footer">
      <div className="s-wrap s-footer-in">
        <div className="s-sign">
          <a href="#top" className="s-sign-brand" aria-label="Hune, back to top"><Logo /><span>Hune</span></a>
          <p className="s-serif s-motto">the top of the mast</p>
          <p className="s-foot-note">An open-source desktop browser, written in Rust on Servo.</p>
        </div>
        <nav className="s-foot-links" aria-label="Footer">
          <div>
            <p>Browser</p>
            <a href="#features">Why Hune</a>
            <a href="#engines">Two engines</a>
            <a href="#mods">Mods</a>
            <a href="#roadmap">Roadmap</a>
            <a href="#early">Early builds</a>
          </div>
          <div>
            <p>Project</p>
            <a href={repo}>GitHub</a>
            <a href={`${repo}/issues`}>Issues</a>
            <a href={`${repo}/subscription`}>Watch</a>
          </div>
        </nav>
      </div>
      <div className="s-wrap s-foot-base">
        <span>Built in the open</span>
        <span>pre-alpha · phase 1</span>
      </div>
    </footer>
  );
}
