import { download } from '../../content/site';
import { DownloadButton } from '../Download';
import { ridgeMask } from '../ridgeMask';

// The copy follows the state of the download button (content/site.js)
const copy = {
  live: ['Now', 'Try Hune.', 'Hune is pre-alpha. Builds are published on GitHub as they land, with rough edges.'],
  waitlist: ['Soon', 'v1 is coming.', 'Hune is pre-alpha and there is no public build yet. Follow the build on GitHub and you’ll see the first signed Windows release when it lands.'],
  disabled: ['Soon', 'Watch Hune take shape.', 'There is no build to download yet. Follow the repository and you’ll hear when the first one lands.'],
};

const shots = [['day', 'm-dawn-day'], ['glow', 'm-dawn-night']];

export function Dawn() {
  const [word, title, lede] = copy[download.state];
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
        <p className="m-dawn-word"><span>{word}</span></p>
      </div>

      <div className="m-dawn-copy">
        <h2 className="m-title" id="dawn-title">{title}</h2>
        <p className="m-lede">{lede}</p>
        <div className="m-dawn-ctas">
          <DownloadButton />
        </div>
      </div>
    </section>
  );
}
