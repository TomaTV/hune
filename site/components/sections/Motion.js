'use client';

import { useRef } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import { useGSAP } from '@gsap/react';

gsap.registerPlugin(useGSAP, ScrollTrigger, SplitText);

export function Motion({ children }) {
  const root = useRef(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();

      mm.add('(prefers-reduced-motion: no-preference)', () => {
        // The nav pill steps aside while the scenes are pinned, so you are inside the desert, then comes back
        const nav = document.querySelector('.nav');
        ScrollTrigger.create({
          trigger: '.m-scenes', start: 'top top', end: 'bottom bottom',
          onToggle: (self) => { nav.dataset.hidden = self.isActive; },
        });

        // Manifesto: each word lights up in turn as the statement scrolls in under the hero
        const words = SplitText.create('.m-statement', { type: 'words', wordsClass: 'm-word-split', aria: 'none' }).words;
        // The words fade through their text colour (--a), not opacity, so a selection behind them stays even
        gsap.fromTo(words, { '--a': 0.14 }, {
          '--a': 1, stagger: 0.1, ease: 'none',
          scrollTrigger: { trigger: '.m-statement', start: 'top 72%', end: 'bottom 55%', scrub: true },
        });

        // Scenes: the frame peeks in as a wide rectangle, opens once it pins,
        // then the desert runs from day to dusk to night (entry = 0 to 1, pinned = 1 to 3)
        const shots = gsap.utils.toArray('.m-frame picture');
        const names = gsap.utils.toArray('.m-word');
        const scenes = gsap.timeline({
          defaults: { ease: 'none' },
          scrollTrigger: { trigger: '.m-scenes', start: 'top bottom', end: 'bottom bottom', scrub: true, invalidateOnRefresh: true },
        });
        // On a phone the frame is tall, so it peeks in with less taken off the sides to still read as a wide band
        const peek = () => (innerWidth < 760 ? 'inset(3% 5% round 24px)' : 'inset(4% 15% round 28px)');
        scenes
          .fromTo('.m-frame', { clipPath: peek }, { clipPath: 'inset(0% 0% round 28px)', duration: 1.45, ease: 'power1.inOut' }, 0)
          .fromTo('.m-shot', { scale: 1.12 }, { scale: 1, duration: 1.8 }, 0)
          .fromTo('.m-words', { scale: 0.7 }, { scale: 1, duration: 1.45, ease: 'power1.inOut' }, 0);
        shots.slice(1).forEach((shot, i) => {
          scenes.to(shot, { opacity: 1, duration: 0.3 }, 1.85 + i * 0.6);
        });
        names.forEach((name, i) => {
          if (i > 0) scenes.fromTo(name, { opacity: 0, yPercent: 30 }, { opacity: 1, yPercent: 0, duration: 0.25 }, 2 + (i - 1) * 0.6);
          if (i < names.length - 1) scenes.to(name, { opacity: 0, yPercent: -30, duration: 0.25 }, 1.75 + i * 0.6);
        });

        // Two engines: the loop itself is CSS; it only runs while the line is on screen
        const flow = root.current.querySelector('.m-flow');
        ScrollTrigger.create({
          trigger: flow, start: 'top bottom', end: 'bottom top',
          onToggle: (self) => { flow.dataset.playing = self.isActive; },
        });

        // Where it stands: the phases settle in once, then each bar fills to where the phase is
        gsap.timeline({ scrollTrigger: { trigger: '.m-tl', start: 'top 80%', once: true } })
          .from('.m-tl li', { autoAlpha: 0, y: 16, duration: 1.1, stagger: 0.1, ease: 'expo.out' }, 0)
          .from('.m-tl-bar i', { scaleX: 0, duration: 1.4, ease: 'power2.inOut' }, 0.4)
          .from('.m-tl-here', { autoAlpha: 0, duration: 0.6 }, 1.4);

        // Dawn: the word rises behind the crest like a sun; the photo itself stays still
        gsap.fromTo('.m-dawn-word span', { yPercent: 110 }, {
          yPercent: 0, ease: 'none',
          scrollTrigger: { trigger: '.m-dawn', start: 'top bottom', end: 'bottom bottom', scrub: true },
        });
        gsap.from('.m-dawn-copy > *', {
          y: 24, autoAlpha: 0, duration: 1.2, stagger: 0.1, ease: 'expo.out',
          scrollTrigger: { trigger: '.m-dawn', start: 'top 35%', once: true },
        });

        return () => { delete nav.dataset.hidden; };
      });

      document.fonts?.ready.then(() => ScrollTrigger.refresh());
    },
    { scope: root },
  );

  return <div className="m-sheet" ref={root}>{children}</div>;
}
