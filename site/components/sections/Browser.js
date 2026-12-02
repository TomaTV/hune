import { Logo } from '../Logo';

const tabs = ['R', 'M', 'S', 'B'];

export function Browser() {
  return (
    <section className="m-browser" id="browser">
      <div className="m-wrap m-head">
        <p className="m-kicker">The browser</p>
        <h2 className="m-title">An interface that gets out of&nbsp;the&nbsp;way.</h2>
        <p className="m-note">Sketch · the interface is being designed</p>
      </div>

      <div className="m-stage">
        <div className="m-app" aria-hidden="true">
          <div className="m-bar">
            <span className="m-nav">
              <svg viewBox="0 0 16 16"><path d="M13 8H3.5M7.5 4 3.5 8l4 4" /></svg>
              <svg viewBox="0 0 16 16"><path d="M12.5 8a4.5 4.5 0 1 1-1.3-3.2M12.5 3v2.6H9.9" /></svg>
            </span>
            <span className="m-address">
              <span className="m-url">hune://new</span>
              <span className="m-address-icons">
                <svg viewBox="0 0 16 16"><path d="M8 2.5 13 4.5v3.2c0 3-2.2 5.1-5 5.8-2.8-.7-5-2.8-5-5.8V4.5Z" /></svg>
                <svg viewBox="0 0 16 16"><rect x="2.5" y="3.5" width="11" height="9" rx="2" /><path d="M8 3.5v9" /></svg>
              </span>
            </span>
            <span className="m-win"><i /><i /><i /></span>
          </div>

          <div className="m-body">
            <div className="m-rail">
              {tabs.map((t, i) => <span key={t} className={`m-tab${i === 0 ? ' m-tab-on' : ''}`}>{t}</span>)}
              <span className="m-rail-foot">
                <span className="m-rule" />
                <span className="m-spaces"><i /><i /><i /><b /></span>
              </span>
            </div>

            <div className="m-page">
              <svg className="m-gust" viewBox="0 0 600 120" preserveAspectRatio="none">
                <path d="M-10 70 C 120 30, 230 100, 340 62 S 520 26, 610 50" />
                <path d="M-10 92 C 140 70, 260 112, 390 84 S 540 64, 610 78" />
              </svg>
              <Logo className="m-page-logo" />
              <span className="m-search">Search or enter an address</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
