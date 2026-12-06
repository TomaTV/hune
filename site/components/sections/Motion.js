'use client';

import { useRef } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import { useGSAP } from '@gsap/react';
import { scroller } from '../SmoothScroll';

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

        // Where it stands: the section is as tall as the track is wide, so scrolling down through it runs the cards to the left.
        // The height is set before every ScrollTrigger refresh (resize, fonts), the tween reads the travel again after it.
        const road = document.querySelector('.m-road');
        const pin = road.querySelector('.m-road-pin');
        const track = road.querySelector('.m-road-track');
        const travel = () => Math.max(0, track.scrollWidth - pin.clientWidth);
        const size = () => { road.style.height = `${pin.offsetHeight + travel()}px`; };
        size();
        ScrollTrigger.addEventListener('refreshInit', size);
        gsap.to(track, {
          x: () => -travel(), ease: 'none',
          scrollTrigger: { trigger: road, start: 'top top', end: 'bottom bottom', scrub: true, invalidateOnRefresh: true },
        });
        // The heading, then the cards one after the other, as the section comes up
        gsap.timeline({ scrollTrigger: { trigger: road, start: 'top 72%', once: true } })
          .fromTo('.m-road-head > *', { y: 28, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 1.1, stagger: 0.08, ease: 'expo.out' }, 0)
          .fromTo('.m-road-step', { y: 28, x: 40, autoAlpha: 0 }, { y: 0, x: 0, autoAlpha: 1, duration: 1.3, stagger: 0.08, ease: 'expo.out' }, 0.2);

        // Dawn: the word rises behind the crest like a sun; the photo itself stays still
        gsap.fromTo('.m-dawn-word span', { yPercent: 110 }, {
          yPercent: 0, ease: 'none',
          scrollTrigger: { trigger: '.m-dawn', start: 'top bottom', end: 'bottom bottom', scrub: true },
        });
        gsap.fromTo('.m-dawn-copy > *', { y: 24, autoAlpha: 0 }, {
          y: 0, autoAlpha: 1, duration: 1.2, stagger: 0.1, ease: 'expo.out',
          scrollTrigger: { trigger: '.m-dawn', start: 'top 35%', once: true },
        });

        // What it looks like: the heading, the list and the stage settle in as they come into view
        gsap.set('.m-show-title, .m-show-item, .m-show-stage, .m-show-note', { y: 28, autoAlpha: 0 });
        ScrollTrigger.batch('.m-show-title, .m-show-item, .m-show-stage, .m-show-note', {
          start: 'top 90%', once: true,
          onEnter: (els) => gsap.to(els, { y: 0, autoAlpha: 1, duration: 1.1, stagger: 0.08, ease: 'expo.out' }),
        });

        // Every start state is now set by GSAP itself: the CSS ones can go
        document.documentElement.classList.remove('anim-pending');

        return () => {
          delete nav.dataset.hidden;
          ScrollTrigger.removeEventListener('refreshInit', size);
          road.style.height = '';
        };
      });

      // What it looks like, on a wide screen: the stage is pinned (sections.css) and the scroll through it picks the
      // active feature. Each one has an equal share; its bar in the list fills with the scroll, and its capture takes the stage.
      mm.add('(prefers-reduced-motion: no-preference) and (min-width: 900px)', () => {
        const show = document.querySelector('.m-show');
        const items = gsap.utils.toArray('.m-show-item');
        const shots = gsap.utils.toArray('.m-show-shot');
        const n = items.length;
        let active = -1;
        const update = (self) => {
          const at = self.progress * n;
          const i = Math.min(n - 1, Math.floor(at));
          items.forEach((el, j) => el.style.setProperty('--p', j < i ? 1 : j > i ? 0 : Math.min(1, at - i)));
          if (i === active) return;
          active = i;
          for (const list of [items, shots]) list.forEach((el, j) => { el.dataset.state = j < i ? 'before' : j === i ? 'on' : 'after'; });
        };
        const st = ScrollTrigger.create({ trigger: show, start: 'top top', end: 'bottom bottom', onUpdate: update, onRefresh: update });
        // A click on a feature scrolls to its share
        const onClick = (e) => {
          const item = e.target.closest('.m-show-item');
          if (!item) return;
          const y = st.start + ((+item.dataset.i + 0.2) / n) * (st.end - st.start);
          if (scroller.lenis) scroller.lenis.scrollTo(y, { duration: 1.2 });
          else scrollTo({ top: y, behavior: 'smooth' });
        };
        show.addEventListener('click', onClick);
        return () => {
          show.removeEventListener('click', onClick);
          items.forEach((el, j) => { el.style.removeProperty('--p'); el.dataset.state = j ? 'after' : 'on'; });
          shots.forEach((el, j) => { el.dataset.state = j ? 'after' : 'on'; });
        };
      });

      document.fonts?.ready.then(() => ScrollTrigger.refresh());
    },
    { scope: root },
  );

  return <div className="m-sheet" ref={root}>{children}</div>;
}
