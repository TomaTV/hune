import { download } from '../../content/site';
import { DownloadButton } from '../Download';
import { ridgeMask } from '../ridgeMask';

// The copy follows the state of the download button (content/site.js)
const copy = {
  early: ['Soon', 'The first build is close.', 'v1.0 will be the first signed build for Windows. Until it lands, the code and every change are on GitHub.'],
  live: ['Now', 'Hune 1.0 is here.', 'The first signed build for Windows. Free and open source.'],
  waitlist: ['Soon', 'The first build is close.', 'v1.0 will be the first signed build for Windows. Join the list to hear when it lands.'],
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
