import { features } from '../../content/features';
import { FeatureMedia } from './FeatureMedia';

// What it looks like: one showcase. On a wide screen the stage pins while the list is scrolled through,
// and the capture of the active feature takes its place (Motion.js). On a phone, with reduced motion or without JS,
// each capture simply sits above its text.
export function Features() {
  return (
    <section className="m-show" id="features" aria-labelledby="features-title" style={{ '--n': features.length }}>
      <div className="m-show-pin">
        <div className="m-show-grid">
          <div className="m-show-side">
            <h2 className="m-title m-show-title" id="features-title">Made for a full day of tabs.</h2>
            <ol className="m-show-list">
              {features.map((f, i) => (
                <li key={f.name} className="m-show-item" data-i={i} data-state={i ? 'after' : 'on'}>
                  <FeatureMedia media={f.media} name={f.name} className="m-show-inline" />
                  <h3>{f.name}</h3>
                  <div className="m-show-text"><p>{f.text}</p></div>
                  <span className="m-show-bar" aria-hidden="true" />
                </li>
              ))}
            </ol>
            <p className="m-note m-show-note">Design mock-ups of the interface.</p>
          </div>
          <div className="m-show-stage" aria-hidden="true">
            {features.map((f, i) => (
              <div key={f.name} className="m-show-shot" data-state={i ? 'after' : 'on'}>
                <FeatureMedia media={f.media} name={f.name} decorative />
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
