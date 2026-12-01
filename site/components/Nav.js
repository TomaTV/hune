'use client';

import { useEffect, useState } from 'react';
import { Logo } from './Logo';

const links = [
  ['Why Hune', '#features'],
  ['Early builds', '#early'],
  ['GitHub', 'https://github.com/TomaTV/hune'],
];

export function Nav() {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const update = () => setScrolled(scrollY > innerHeight * 0.55);
    update();
    addEventListener('scroll', update, { passive: true });
    return () => removeEventListener('scroll', update);
  }, []);

  const toggleTheme = () => {
    const root = document.documentElement;
    root.dataset.theme = root.dataset.theme === 'night' ? 'day' : 'night';
  };

  return (
    <nav className="nav" data-scrolled={scrolled} data-open={open} aria-label="Main">
      <div className="nav-bar">
        <a className="brand" href="#top" aria-label="Hune, home">
          <Logo />
          <span>Hune</span>
        </a>
        <div className="links">
          {links.map(([label, href]) => <a key={label} href={href}>{label}</a>)}
        </div>
        <div className="actions">
          <button className="icon-btn" type="button" onClick={toggleTheme} aria-label="Switch between day and night">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <g className="sun"><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" /></g>
              <path className="moon" d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />
            </svg>
          </button>
          <a className="btn btn-small" href="#early">Get early builds</a>
          <button className="icon-btn burger" type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls="menu" aria-label="Menu">
            <span /><span />
          </button>
        </div>
      </div>
      <div className="menu" id="menu">
        {links.map(([label, href]) => <a key={label} href={href} onClick={() => setOpen(false)}>{label}</a>)}
        <a className="btn" href="#early" onClick={() => setOpen(false)}>Get early builds</a>
      </div>
    </nav>
  );
}
