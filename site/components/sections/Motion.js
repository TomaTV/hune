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
        // then the desert runs from day to dusk to night (entry = 0 to 1, pinned = 1 to 6.2, spread over the section's 330svh)
        const shots = gsap.utils.toArray('.m-frame picture');
        const names = gsap.utils.toArray('.m-word');
        const scenes = gsap.timeline({
          defaults: { ease: 'none' },
          scrollTrigger: { trigger: '.m-scenes', start: 'top bottom', end: 'bottom bottom', scrub: true, invalidateOnRefresh: true },
        });
        // On a phone the frame is tall, so it peeks in with less taken off the sides to still read as a wide band
        const peek = () => (innerWidth < 760 ? 'inset(8% 10% round 24px)' : 'inset(11% 22% round 28px)');
        scenes
          .fromTo('.m-frame', { clipPath: peek }, { clipPath: 'inset(0% 0% round 28px)', duration: 1.45, ease: 'power1.inOut' }, 0)
          .fromTo('.m-shot', { scale: 1.12 }, { scale: 1, duration: 1.8 }, 0)
          .fromTo('.m-words', { scale: 0.7 }, { scale: 1, duration: 1.45, ease: 'power1.inOut' }, 0);
        // The timeline is stretched over the whole section, so a unit is about half a screen of scroll. A word is held for about
        // a unit and a half between two changes, and the changes themselves take half a unit.
        const changes = [2.6, 4.4];
        shots.slice(1).forEach((shot, i) => {
          scenes.to(shot, { opacity: 1, duration: 0.5 }, changes[i]);
        });
        names.forEach((name, i) => {
          if (i > 0) scenes.fromTo(name, { opacity: 0, yPercent: 30 }, { opacity: 1, yPercent: 0, duration: 0.35 }, changes[i - 1] + 0.2);
          if (i < names.length - 1) scenes.to(name, { opacity: 0, yPercent: -30, duration: 0.35 }, changes[i] - 0.1);
        });
        // The last word stays up to the end of the pin
        scenes.set({}, {}, 6.2);

        // Where it stands: the phases settle in once along the rail
        gsap.timeline({ scrollTrigger: { trigger: '.m-tl', start: 'top 80%', once: true } })
          .fromTo('.m-tl li', { autoAlpha: 0, y: 16 }, { autoAlpha: 1, y: 0, duration: 1.1, stagger: 0.1, ease: 'expo.out' }, 0)
          .fromTo('.m-tl-node', { scale: 0 }, { scale: 1, duration: 0.8, stagger: 0.1, ease: 'back.out(2)' }, 0.2);

        // Dawn: the word rises behind the crest like a sun; the photo itself stays still
        gsap.fromTo('.m-dawn-word span', { yPercent: 110 }, {
          yPercent: 0, ease: 'none',
          scrollTrigger: { trigger: '.m-dawn', start: 'top bottom', end: 'bottom bottom', scrub: true },
        });
        gsap.fromTo('.m-dawn-copy > *', { y: 24, autoAlpha: 0 }, {
          y: 0, autoAlpha: 1, duration: 1.2, stagger: 0.1, ease: 'expo.out',
          scrollTrigger: { trigger: '.m-dawn', start: 'top 35%', once: true },
        });

        // The captures of what it does settle in as each one comes into view
        gsap.set('.m-feat', { y: 28, autoAlpha: 0 });
        ScrollTrigger.batch('.m-feat', {
          start: 'top 90%', once: true,
          onEnter: (els) => gsap.to(els, { y: 0, autoAlpha: 1, duration: 1.1, stagger: 0.1, ease: 'expo.out' }),
        });

        // Every start state is now set by GSAP itself: the CSS ones can go
        document.documentElement.classList.remove('anim-pending');

        return () => { delete nav.dataset.hidden; };
      });

      document.fonts?.ready.then(() => ScrollTrigger.refresh());
    },
    { scope: root },
  );

  return <div className="m-sheet" ref={root}>{children}</div>;
}
