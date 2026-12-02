const scenes = [
  { src: 'day', word: 'Light' },
  { src: 'glow', word: 'Fast' },
  { src: 'night', word: 'Private' },
];

export function Scenes() {
  return (
    <section className="m-scenes" aria-label="Light, fast, private">
      <div className="m-pin">
        <div className="m-frame">
          {scenes.map((s) => (
            <picture key={s.src}>
              <source srcSet={`/hero/${s.src}.avif`} type="image/avif" />
              <img className="m-shot" src={`/hero/${s.src}.webp`} alt="" loading="lazy" />
            </picture>
          ))}
          <div className="m-words" aria-hidden="true">
            {scenes.map((s) => <span key={s.word} className="m-word">{s.word}</span>)}
          </div>
        </div>
      </div>
    </section>
  );
}
