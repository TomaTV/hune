'use client';

import { useRef } from 'react';
import gsap from 'gsap';
import { DrawSVGPlugin } from 'gsap/DrawSVGPlugin';
import { SplitText } from 'gsap/SplitText';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useGSAP } from '@gsap/react';
import { Nav } from './Nav';
import { ridge } from './ridge';

gsap.registerPlugin(useGSAP, DrawSVGPlugin, SplitText, ScrollTrigger);

function Sky({ className }) {
  return (
    <>
      <picture>
        <source srcSet="/hero/day.avif" type="image/avif" />
        <img className={`${className} day`} src="/hero/day.webp" alt="" fetchPriority="high" />
      </picture>
      <picture>
        <source srcSet="/hero/night.avif" type="image/avif" />
        <img className={`${className} night`} src="/hero/night.webp" alt="" />
      </picture>
    </>
  );
}

export function Hero() {
  const root = useRef(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();

      mm.add('(prefers-reduced-motion: no-preference)', () => {
        const chars = SplitText.create('.wordmark', { type: 'chars' }).chars;
        const words = SplitText.create('.headline', { type: 'words', mask: 'words' }).words;
        gsap.set(['[data-reveal]', '.gusts path', '.nav .brand svg'], { visibility: 'visible' });

        const pieces = gsap.utils.toArray('.nav .brand .piece');
        gsap.set(pieces, { stroke: 'currentColor', strokeWidth: 14, fillOpacity: 0, drawSVG: '0%' });

        const tl = gsap.timeline({ defaults: { ease: 'expo.out' } });
        const t = 0;

        tl.fromTo('.world', { scale: 1.12 }, { scale: 1, duration: 3.2, ease: 'power3.out' }, t)
          .fromTo('.gusts path', { drawSVG: '0% 0%' }, { drawSVG: '0% 100%', duration: 1.7, stagger: 0.16, ease: 'power2.inOut' }, t + 0.2)
          .to('.gusts path', { drawSVG: '100% 100%', duration: 1.5, stagger: 0.16, ease: 'power2.inOut' }, t + 1.1)
          .from(chars, { yPercent: 120, duration: 1.9, stagger: 0.09 }, t + 0.35)
          .from(words, { yPercent: 110, duration: 1.2, stagger: 0.05 }, t + 1)
          .from('.lede', { y: 18, autoAlpha: 0, duration: 1.2 }, t + 1.25)
          .from('.hero-ctas', { y: 18, autoAlpha: 0, duration: 1.2 }, t + 1.4)
          .from('.nav .brand span, .nav .links, .nav .actions', { y: -12, autoAlpha: 0, duration: 1.2, stagger: 0.06 }, t + 0.9)
          // The two strokes of the logo meet in the nav like two gusts
          .from('.nav .brand .piece-left', { x: -60, y: 40, duration: 1.4 }, t + 0.8)
          .from('.nav .brand .piece-right', { x: 60, y: -40, duration: 1.4 }, t + 0.85)
          .to(pieces, { drawSVG: '100%', duration: 1, stagger: 0.06, ease: 'power2.inOut' }, t + 0.8)
          .to(pieces, { fillOpacity: 1, strokeWidth: 0, duration: 0.5, stagger: 0.06, ease: 'power2.out' }, t + 1.5);

        // Scrolling away: the title drifts up slower than the page while the scene comes closer
        gsap.timeline({ scrollTrigger: { trigger: root.current, start: 'top top', end: 'bottom top', scrub: 0.6 } })
          .to('.world-scroll', { scale: 1.06, ease: 'none' }, 0)
          .to('.title', { yPercent: -18, ease: 'none' }, 0)
          .to('.copy', { y: -60, autoAlpha: 0, ease: 'none' }, 0);
      });
    },
    { scope: root },
  );

  return (
    <header className="hero" id="top" ref={root}>
      <svg width="0" height="0" aria-hidden="true" style={{ position: 'absolute' }}>
        <clipPath id="ridge" clipPathUnits="objectBoundingBox">
          <path d={ridge} />
        </clipPath>
      </svg>

      <Nav />

      <div className="world-scroll">
        <div className="world">
          <div className="layer sky-layer" aria-hidden="true">
            <Sky className="sky" />
          </div>

          <div className="layer stage behind">
            <div className="title">
              <h1 className="wordmark" data-reveal>Hune</h1>
            </div>
          </div>

          <svg className="layer gusts" viewBox="0 0 1672 941" preserveAspectRatio="none" aria-hidden="true">
            <path d="M-40 250 C 300 210, 520 300, 820 250 S 1300 190, 1720 240" />
            <path d="M-40 330 C 260 300, 600 360, 900 320 S 1400 280, 1720 330" />
            <path d="M-40 175 C 420 150, 700 220, 1040 180 S 1500 140, 1720 170" />
          </svg>

          <div className="layer stage">
            <div className="copy">
              <p className="headline" data-reveal>A browser as light as the wind.</p>
              <p className="lede" data-reveal>Open source, written in Rust, built on Servo. Fast, frugal, and private from the first page.</p>
              <div className="hero-ctas" data-reveal>
                <a className="btn" href="#early">Get early builds</a>
                <a className="link" href="https://github.com/TomaTV/hune">Read the code <span aria-hidden="true">→</span></a>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="grain" aria-hidden="true" />

    </header>
  );
}
