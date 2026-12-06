'use client';

import { useEffect } from 'react';
import 'lenis/dist/lenis.css';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

gsap.registerPlugin(ScrollTrigger);

// The running Lenis instance, for the sections that scroll the page themselves (the feature list in Motion.js)
export const scroller = { lenis: null };

// Lenis loads in its own chunk, after the first render, so it is not part of the JavaScript the hero waits for
export function SmoothScroll() {
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let stop;
    let gone = false;
    import('lenis').then(({ default: Lenis }) => { if (!gone) stop = start(Lenis); });
    return () => { gone = true; stop?.(); };
  }, []);

  return null;
}

function start(Lenis) {
  // Lenis is the only smoothing layer: scroll-linked tweens use scrub: true, so they never lag behind it twice.
  // Driven by GSAP's ticker without lag smoothing, so Lenis and ScrollTrigger always read the same frame.
  // A mouse wheel sends notches of 100 or 120 px, a trackpad small continuous deltas. Only the wheel is sped up,
  // a little everywhere and more while the pinned scenes are on screen, so trackpad and touch feel stays as it was.
  const virtualScroll = (data) => {
    const dy = data.event.deltaY;
    if (data.event.type !== 'wheel' || data.event.deltaMode !== 0 || !dy || (Math.abs(dy) % 100 && Math.abs(dy) % 120)) return true;
    const r = document.querySelector('.m-scenes')?.getBoundingClientRect();
    data.deltaY *= r && r.top < innerHeight && r.bottom > 0 ? 1.6 : 1.2;
    return true;
  };
  const lenis = new Lenis({ lerp: 0.12, autoRaf: false, virtualScroll });
  scroller.lenis = lenis;
  // ScrollTrigger keeps its own memory of scroll positions; start clean so every load begins at the top
  ScrollTrigger.clearScrollMemory('manual');
  if (!location.hash) lenis.scrollTo(0, { immediate: true, force: true });
  lenis.on('scroll', ScrollTrigger.update);
  const tick = (time) => lenis.raf(time * 1000);
  gsap.ticker.add(tick);
  gsap.ticker.lagSmoothing(0);

  // In-page links. A short hop glides; a long one, or one across the pinned scenes, fades out, jumps and fades back,
  // so the page never scrolls through Light / Fast / Private on its way.
  const root = document.documentElement;
  let timer;
  const onClick = (e) => {
    const a = e.target.closest?.('a[href^="#"]');
    if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey) return;
    const id = a.getAttribute('href').slice(1);
    const el = id === 'top' ? null : document.getElementById(id);
    if (id !== 'top' && !el) return;
    e.preventDefault();
    const to = el ? el.getBoundingClientRect().top + scrollY : 0;
    const from = scrollY;
    const pin = document.querySelector('.m-scenes');
    const p0 = pin ? pin.offsetTop : Infinity;
    const crosses = pin && Math.min(from, to) < p0 + pin.offsetHeight - innerHeight && Math.max(from, to) > p0;
    if (!crosses && Math.abs(to - from) < innerHeight * 1.5) {
      lenis.scrollTo(to, { duration: 1 });
      return;
    }
    clearTimeout(timer);
    root.dataset.jump = 'out';
    timer = setTimeout(() => {
      lenis.scrollTo(to, { immediate: true, force: true });
      ScrollTrigger.update();
      requestAnimationFrame(() => { root.dataset.jump = 'in'; });
      timer = setTimeout(() => { delete root.dataset.jump; }, 400);
    }, 220);
  };
  document.addEventListener('click', onClick);

  return () => {
    document.removeEventListener('click', onClick);
    clearTimeout(timer);
    delete root.dataset.jump;
    gsap.ticker.remove(tick);
    gsap.ticker.lagSmoothing(500, 33);
    lenis.destroy();
    scroller.lenis = null;
  };
}
