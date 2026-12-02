import { follow } from '../links';
import { ridgeMask } from '../ridgeMask';

const shots = [['day', 'm-dawn-day'], ['glow', 'm-dawn-night']];

export function Dawn() {
  return (
    <section className="m-dawn" aria-labelledby="dawn-title">
      <div className="layer" aria-hidden="true">
        {shots.map(([src, cls]) => (
          <picture key={src}>
            <source srcSet={`/hero/${src}.avif`} type="image/avif" />
            <img className={`m-dawn-shot ${cls}`} src={`/hero/${src}.webp`} alt="" loading="lazy" />
          </picture>
        ))}
      </div>

      <div className="layer behind m-dawn-sun" style={ridgeMask} aria-hidden="true">
        <p className="m-dawn-word"><span>Soon</span></p>
      </div>

      <div className="m-dawn-copy">
        <h2 className="m-title" id="dawn-title">Watch Hune take shape.</h2>
        <p className="m-lede">There is no build to download yet. Follow the repository and you’ll hear when the first one lands.</p>
        <div className="m-dawn-ctas">
          <a className="btn" href={follow.href}>{follow.label}</a>
        </div>
      </div>
    </section>
  );
}
