'use client';

import { useEffect, useRef, useState } from 'react';
import { Logo } from '../Logo';

const rules = [
  { key: 'tint', sel: ':root', decl: '--accent: #E0763A;' },
  { key: 'compact', sel: '.tab-rail', decl: 'display: none;' },
  { key: 'round', sel: '.page', decl: 'border-radius: 28px;' },
];

const steps = [
  ['Interface CSS'],
  ['Site styles'],
  ['User scripts'],
  ['WebExtensions subset', 'later'],
];

const tiles = ['R', 'M', 'D', 'W'];

export function MakeItYours() {
  const root = useRef(null);
  const touched = useRef(false);
  const [on, setOn] = useState({});

  // The example mod applies itself, one rule at a time, the first time it comes into view
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setOn({ tint: true, compact: true, round: true });
      return;
    }
    const timers = [];
    const io = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      io.disconnect();
      rules.forEach((r, i) => {
        timers.push(setTimeout(() => {
          if (!touched.current) setOn((s) => ({ ...s, [r.key]: true }));
        }, 700 + i * 1100));
      });
    }, { threshold: 0.6 });
    io.observe(root.current);
    return () => {
      io.disconnect();
      timers.forEach(clearTimeout);
    };
  }, []);

  const toggle = (key) => {
    touched.current = true;
    setOn((s) => ({ ...s, [key]: !s[key] }));
  };

  return (
    <section className="m-mods" id="mods">
      <div className="m-wrap">
        <div className="m-mod-stage">
          <div className="m-mods-text">
            <p className="m-kicker">Make it yours</p>
            <h2 className="m-title">Restyle the browser with a few lines of CSS.</h2>
            <p className="m-lede">
              Mods come before extensions. Change how Hune looks, restyle the sites you read, or run your own
              scripts on them.
            </p>
            <ol className="m-steps">
              {steps.map(([label, later]) => <li key={label} data-later={!!later}>{label}{later && <span>{later}</span>}</li>)}
            </ol>
          </div>

          <div className="m-mod-demo" ref={root}>
            <div className="m-mini" data-tint={!!on.tint} data-compact={!!on.compact} data-round={!!on.round} aria-hidden="true">
              <div className="m-mini-bar">
                <span className="m-mini-nav"><i /><i /></span>
                <span className="m-mini-url">hune://new</span>
                <span className="m-mini-win"><i /><i /><i /></span>
              </div>
              <div className="m-mini-body">
                <div className="m-mini-rail">
                  <b /><i /><i /><i />
                </div>
                <div className="m-mini-page">
                  <Logo className="m-mini-logo" />
                  <span className="m-mini-search"><em />Search or enter an address</span>
                  <span className="m-mini-tiles">{tiles.map((t) => <i key={t}>{t}</i>)}</span>
                </div>
              </div>
            </div>

            <div className="m-code">
              <div className="m-code-head">
                <span><i />dusk.css</span>
                <span>example mod</span>
              </div>
              {rules.map((r, i) => (
                <button key={r.key} type="button" className="m-rule-line" aria-pressed={!!on[r.key]} onClick={() => toggle(r.key)}>
                  <span className="m-ln" aria-hidden="true">{i + 1}</span>
                  <code>
                    <span className="m-sel">{r.sel}</span> {'{'} <span className="m-decl">{r.decl}</span> {'}'}
                  </code>
                  <span className="m-switch" aria-hidden="true" />
                </button>
              ))}
              <p className="m-code-hint">Tap a line to switch it off and on.</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
