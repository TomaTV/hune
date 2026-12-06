// Light, fast, private: the desert runs from day to night while each word, and the line that backs it, takes its turn
const scenes = [
  { src: 'day', word: 'Light', line: 'Tabs you leave alone fall asleep and give their memory back.' },
  { src: 'glow', word: 'Fast', line: 'Hidden tabs are throttled, so the page in front gets the machine.' },
  { src: 'night', word: 'Private', line: 'Trackers are blocked by default, and your data stays on your device.' },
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
          <div className="m-words">
            {scenes.map((s) => (
              <p key={s.word} className="m-word">
                <span className="m-word-name">{s.word}</span>
                <span className="m-word-line">{s.line}</span>
              </p>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
