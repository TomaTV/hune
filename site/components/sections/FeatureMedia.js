'use client';

import { useEffect, useRef } from 'react';

const isVideo = (src) => /\.(mp4|webm|mov)(\?|$)/i.test(src);

// A capture of the browser: an image, or a video that plays only while it is on screen (and not at all under reduced motion).
// Without a file, nothing: the feature shows its text alone until a real capture exists.
export function FeatureMedia({ media, name, className = '', decorative = false }) {
  const ref = useRef(null);
  const { src, srcNight, poster, alt, size: [width, height] = [] } = typeof media === 'string' ? { src: media } : media || {};
  const video = src && isVideo(src);

  useEffect(() => {
    const el = ref.current;
    if (!video || !el || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) el.play().catch(() => {}); else el.pause(); }, { threshold: 0.35 });
    io.observe(el);
    return () => io.disconnect();
  }, [video]);

  if (!src) return null;
  if (video) {
    return (
      <div className={`m-media ${className}`}>
        <video ref={ref} src={src} poster={poster} muted loop playsInline preload="metadata" aria-label={decorative ? undefined : alt || name} />
      </div>
    );
  }
  return (
    <div className={`m-media ${className}`}>
      <img className={srcNight ? 'm-img-day' : undefined} src={src} alt={decorative ? '' : alt || name} width={width} height={height} loading="lazy" decoding="async" />
      {srcNight && <img className="m-img-night" src={srcNight} alt="" width={width} height={height} loading="lazy" decoding="async" />}
    </div>
  );
}
