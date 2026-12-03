'use client';

import { useEffect, useRef } from 'react';

const isVideo = (src) => /\.(mp4|webm|mov)(\?|$)/i.test(src);

// A capture of the browser: an image, or a video that plays only while it is on screen (and not at all under reduced motion).
// Without a file, a quiet frame that says the capture is still to come.
export function FeatureMedia({ media, name }) {
  const ref = useRef(null);
  const { src, poster, alt } = typeof media === 'string' ? { src: media } : media || {};
  const video = src && isVideo(src);

  useEffect(() => {
    const el = ref.current;
    if (!video || !el || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) el.play().catch(() => {}); else el.pause(); }, { threshold: 0.35 });
    io.observe(el);
    return () => io.disconnect();
  }, [video]);

  if (!src) {
    return (
      <div className="m-media m-media-empty" role="img" aria-label={`${name}: capture to come`}>
        <svg viewBox="0 0 400 250" preserveAspectRatio="none" aria-hidden="true">
          <path d="M-20 150C60 120 130 170 210 140S340 110 420 140" />
          <path d="M-20 185C70 160 140 205 230 178S350 150 420 178" />
        </svg>
        <span>Capture to come</span>
      </div>
    );
  }
  if (video) {
    return (
      <div className="m-media">
        <video ref={ref} src={src} poster={poster} muted loop playsInline preload="metadata" aria-label={alt || name} />
      </div>
    );
  }
  return (
    <div className="m-media">
      <img src={src} alt={alt || name} loading="lazy" decoding="async" />
    </div>
  );
}
