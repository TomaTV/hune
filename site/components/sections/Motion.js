'use client';

import { useRef } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import { DrawSVGPlugin } from 'gsap/DrawSVGPlugin';
import { useGSAP } from '@gsap/react';

gsap.registerPlugin(useGSAP, ScrollTrigger, SplitText, DrawSVGPlugin);

export function Motion({ children }) {
  const root = useRef(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();

      mm.add('(prefers-reduced-motion: no-preference)', () => {
        const reveals = gsap.utils.toArray('.s-rv');
        gsap.set(reveals, { visibility: 'visible', autoAlpha: 0, y: 28 });
        ScrollTrigger.batch(reveals, {
          start: 'top 90%',
          once: true,
          onEnter: (batch) => gsap.to(batch, { autoAlpha: 1, y: 0, duration: 1.1, ease: 'power3.out', stagger: 0.07, overwrite: true }),
        });

        const words = SplitText.create('.s-statement', { type: 'words' }).words;
        gsap.fromTo(words, { opacity: 0.16 }, {
          opacity: 1, stagger: 0.1, ease: 'none',
          scrollTrigger: { trigger: '.s-statement', start: 'top 80%', end: 'bottom 50%', scrub: true },
        });

        gsap.fromTo('.s-gust path', { drawSVG: '0% 0%' }, {
          drawSVG: '0% 100%', stagger: 0.12, ease: 'none',
          scrollTrigger: { trigger: '.s-intro', start: 'top 85%', end: 'bottom 60%', scrub: 0.8 },
        });
      });

      const spots = gsap.utils.toArray('.s-spot');
      const move = (e) => {
        const r = e.currentTarget.getBoundingClientRect();
        e.currentTarget.style.setProperty('--mx', `${e.clientX - r.left}px`);
        e.currentTarget.style.setProperty('--my', `${e.clientY - r.top}px`);
      };
      spots.forEach((el) => el.addEventListener('pointermove', move));
      document.fonts?.ready.then(() => ScrollTrigger.refresh());
      return () => spots.forEach((el) => el.removeEventListener('pointermove', move));
    },
    { scope: root },
  );

  return <div className="s-sheet" ref={root}>{children}</div>;
}
