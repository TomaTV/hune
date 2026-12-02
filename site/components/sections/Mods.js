const steps = [
  { k: 'First', t: 'Interface CSS', d: 'Restyle Hune itself.' },
  { k: 'First', t: 'Site styles', d: 'Your own CSS, per site.' },
  { k: 'First', t: 'User scripts', d: 'Small scripts that fix a page.' },
  { k: 'Then', t: 'WebExtensions', d: 'A subset of the API, step by step.' },
];

const code = [
  ['c', '/* Interface mod: a calmer tab list */'],
  ['s', ':root', ' {'],
  ['p', '  --tab-height', ': ', 'v', '30px', ';'],
  ['p', '  --accent', ': ', 'v', '#C4684A', ';'],
  ['x', '}'],
  ['x', ''],
  ['s', '.tab:not(:hover) .close', ' {'],
  ['p', '  opacity', ': ', 'v', '0', ';'],
  ['x', '}'],
  ['x', ''],
  ['c', '/* Site style: reader.example */'],
  ['s', 'article', ' {'],
  ['p', '  max-width', ': ', 'v', '68ch', ';'],
  ['p', '  line-height', ': ', 'v', '1.7', ';'],
  ['x', '}'],
];

function Line({ parts }) {
  const [kind, a, b, , v, end] = parts;
  if (kind === 'p') return <><span className="s-tk-p">{a}</span>{b}<span className="s-tk-v">{v}</span>{end}</>;
  if (kind === 's') return <><span className="s-tk-s">{a}</span>{b}</>;
  if (kind === 'c') return <span className="s-tk-c">{a}</span>;
  return a;
}

export function Mods() {
  return (
    <section className="s-section s-mods" id="mods">
      <div className="s-wrap s-split s-split-rev">
        <div className="s-copy">
          <p className="s-eyebrow s-rv">Mods, then extensions</p>
          <h2 className="s-h2 s-rv">Make it yours, <span className="s-serif">one line</span> at a time.</h2>
          <p className="s-body s-rv">
            Hune starts with mods: plain CSS for the interface and for the sites you visit, plus user scripts.
            A subset of the WebExtensions API comes after, one piece at a time.
          </p>
          <ol className="s-steps s-rv">
            {steps.map((s) => (
              <li key={s.t} className={s.k === 'Then' ? 's-later' : ''}>
                <span className="s-step-k">{s.k}</span>
                <span className="s-step-t">{s.t}</span>
                <span className="s-step-d">{s.d}</span>
              </li>
            ))}
          </ol>
        </div>

        <div className="s-code s-rv" aria-hidden="true">
          <div className="s-code-bar">
            <span className="s-code-file">mods/quiet-tabs.css</span>
            <span className="s-switch"><i /></span>
          </div>
          <ol className="s-code-lines">
            {code.map((parts, i) => <li key={i}><Line parts={parts} /></li>)}
          </ol>
        </div>
      </div>
    </section>
  );
}
