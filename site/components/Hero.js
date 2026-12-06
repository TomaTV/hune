'use client';

import { useRef } from 'react';
import gsap from 'gsap';
import { DrawSVGPlugin } from 'gsap/DrawSVGPlugin';
import { SplitText } from 'gsap/SplitText';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useGSAP } from '@gsap/react';
import { Nav } from './Nav';
import { ridgeMask } from './ridgeMask';
import { repo } from './links';
import { DownloadButton } from './Download';

gsap.registerPlugin(useGSAP, DrawSVGPlugin, SplitText, ScrollTrigger);

// The intro plays once per page load. React can unmount and remount the hero just after the intro has started
// (Strict Mode in development, a hydration retry): Firefox, which decodes the photo sooner, often starts it before that.
// A remount picks the intro up where it was, instead of jumping to the end; once it has ended, a remount shows the end state.
const intro = { started: false, done: false, time: 0 };

function Sky({ className }) {
  return (
    <>
      <picture>
        <source srcSet="/hero/day.avif" type="image/avif" />
        <img className={`${className} day`} src="/hero/day.webp" alt="" fetchPriority="high" />
      </picture>
      <picture>
        <source srcSet="/hero/night.avif" type="image/avif" />
        <img className={`${className} night`} src="/hero/night.webp" alt="" fetchPriority="low" />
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
        const chars = SplitText.create('.wordmark', { type: 'chars', charsClass: 'wm-char' }).chars;
        // The headline is split only for its entrance, then put back as plain text so it selects like any other text
        const head = SplitText.create('.headline', { type: 'words', mask: 'words', aria: 'none' });
        const words = head.words;

        const pieces = gsap.utils.toArray('.nav .brand .piece');
        gsap.set(pieces, { stroke: 'currentColor', strokeWidth: 14, fillOpacity: 0, drawSVG: '0%' });

        const tl = gsap.timeline({ paused: true, defaults: { ease: 'expo.out' } });
        const t = 0;

        tl.fromTo('.world', { autoAlpha: 0, scale: 1.04 }, { autoAlpha: 1, scale: 1, duration: 2.6, ease: 'power2.out' }, t)
          .fromTo('.gusts path', { drawSVG: '0% 0%' }, { drawSVG: '0% 100%', duration: 1.7, stagger: 0.16, ease: 'power2.inOut' }, t + 0.2)
          .to('.gusts path', { drawSVG: '100% 100%', duration: 1.5, stagger: 0.16, ease: 'power2.inOut' }, t + 1.1)
          .from(chars, { yPercent: 120, duration: 1.9, stagger: 0.09 }, t + 0.35)
          .from(words, { yPercent: 110, duration: 1.2, stagger: 0.05 }, t + 1)
          .call(() => head.revert(), null, t + 2.6)
          // The lede rises right behind the headline, short, so the largest paint on a phone is not held back long
          .from('.lede', { y: 12, autoAlpha: 0, duration: 0.6, ease: 'power2.out' }, t + 1.1)
          .from('.status', { y: 18, autoAlpha: 0, duration: 1.2 }, t + 1.4)

          .from('.nav .brand span, .nav .links, .nav .actions', { y: -12, autoAlpha: 0, duration: 1.2, stagger: 0.06 }, t + 0.9)
          // The two strokes of the logo meet in the nav like two gusts
          .from('.nav .brand .piece-left', { x: -60, y: 40, duration: 1.4 }, t + 0.8)
          .from('.nav .brand .piece-right', { x: 60, y: -40, duration: 1.4 }, t + 0.85)
          .to(pieces, { drawSVG: '100%', duration: 1, stagger: 0.06, ease: 'power2.inOut' }, t + 0.8)
          .to(pieces, { fillOpacity: 1, strokeWidth: 0, duration: 0.5, stagger: 0.06, ease: 'power2.out' }, t + 1.5);

        // The timeline has set every piece to its start state: the hero can leave the CSS-hidden state.
        // If the head script's fallback already showed the hero (this script came too late), show the end state.
        const html = document.documentElement;
        const late = html.dataset.intro === 'off';
        html.dataset.intro = 'run';

        // The intro is stepped by hand, at most 1/15 s per frame. The ticker runs without lag smoothing (Lenis needs that),
        // so a stalled main thread (hydration, decoding, a tab loading in the background) would otherwise jump the
        // timeline to its end in one frame and the intro would never be seen. A stall now slows it down instead.
        const step = (time, dt) => {
          tl.time(Math.min(tl.duration(), tl.time() + Math.min(dt, 66) / 1000));
          intro.time = tl.time();
          if (tl.progress() === 1) { intro.done = true; gsap.ticker.remove(step); }
        };

        // Start once the photo of the current theme is decoded and the fonts are in (at most 2.5 s), on a fresh frame,
        // so nothing pops in halfway through
        let live = true;
        if (intro.done || late) { intro.done = true; tl.progress(1); head.revert(); }
        else if (intro.started) { tl.time(intro.time); gsap.ticker.add(step); }
        else {
          const theme = html.dataset.theme === 'night' ? 'night' : 'day';
          const photo = root.current.querySelector(`.sky.${theme}`);
          const ready = Promise.all([photo.decode().catch(() => {}), document.fonts?.ready]);
          Promise.race([ready, new Promise((r) => setTimeout(r, 2500))]).then(() => {
            requestAnimationFrame(() => {
              if (!live) return;
              intro.started = true;
              gsap.ticker.add(step);
            });
          });
        }

        // Scrolling away, three depths: the text, nearest, leaves with the page; the desert lags behind it;
        // the wordmark, furthest, sinks behind the crest. Plain transforms on elements without a CSS translate,
        // so nothing is frozen in pixels on resize.
        gsap.timeline({
          defaults: { ease: 'none' },
          scrollTrigger: { trigger: root.current, start: 'top top', end: 'bottom top', scrub: true, invalidateOnRefresh: true },
        })
          .to('.world-scroll', { yPercent: 32, duration: 1 }, 0)
          .to('.wordmark', { yPercent: 70, duration: 1 }, 0)
          // The text leaves at the speed of the page (it is the nearest layer) and is gone before it reaches the crest
          .to('.copy-in', { y: () => -root.current.offsetHeight * 0.32, duration: 1 }, 0)
          .to('.copy-in', { autoAlpha: 0, duration: 0.22, ease: 'power1.in' }, 0.04);

        return () => { live = false; gsap.ticker.remove(step); };
      });
    },
    { scope: root },
  );

  return (
    <header className="hero" id="top" ref={root}>

      <Nav />

      <div className="world-scroll">
        <div className="world">
          <div className="layer sky-layer" aria-hidden="true">
            <Sky className="sky" />
          </div>

          <div className="layer stage behind" style={ridgeMask}>
            <div className="title">
              <h1 className="wordmark" data-reveal>Hune</h1>
            </div>
          </div>

          <svg className="layer gusts" viewBox="0 0 1672 941" preserveAspectRatio="none" aria-hidden="true">
            <path d="M-40 250 C 300 210, 520 300, 820 250 S 1300 190, 1720 240" />
            <path d="M-40 330 C 260 300, 600 360, 900 320 S 1400 280, 1720 330" />
            <path d="M-40 175 C 420 150, 700 220, 1040 180 S 1500 140, 1720 170" />
          </svg>

          <div className="copy-stage">
            <div className="copy">
              <div className="copy-in">
                <p className="headline" data-reveal>A browser as light as the wind.</p>
                <p className="lede" data-reveal>An open-source browser built on Gecko, the engine behind Firefox. Idle tabs sleep, and trackers are blocked from the first page.</p>
                <div className="status" data-reveal>
                  <div className="ctas">
                    <DownloadButton small />
                    <a className="btn btn-small btn-text" href={repo}>Read the code
                      <svg className="arrow" viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 11.5 11.5 4.5M5.75 4.5h5.75v5.75" /></svg>
                    </a>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

    </header>
  );
}
