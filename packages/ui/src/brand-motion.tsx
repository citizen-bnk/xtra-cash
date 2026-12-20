'use client';
import { useEffect, useRef, useState } from 'react';
import { brandMotion, type BrandMotionPhase } from '@xtra/shared';

export const webBrandMotionEnabled = process.env.NEXT_PUBLIC_UAT_FIRE_ICE_BRAND === '1';
const base = '/brand/motion';
const fallback = base + '/fire-static.png';

export function BrandMotion({ phase, label, size = 68 }: { phase: BrandMotionPhase; label: string; size?: number }) {
  const graphic = useRef<HTMLDivElement>(null);
  const [eligible, setEligible] = useState(false);
  const [paused, setPaused] = useState(false);
  const loops = brandMotion[phase].loops;

  useEffect(() => {
    if (!webBrandMotionEnabled || !graphic.current) return;
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    let inView = false;
    const update = () => setEligible(inView && !preference.matches && document.visibilityState === 'visible');
    // If observation isn't supported, keep the static mark rather than playing offscreen.
    const observer = typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(([entry]) => { inView = !!entry?.isIntersecting; update(); })
      : undefined;
    observer?.observe(graphic.current);
    preference.addEventListener('change', update);
    document.addEventListener('visibilitychange', update);
    return () => {
      observer?.disconnect();
      preference.removeEventListener('change', update);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);
  return <div className="flex flex-col items-center gap-2 text-center">
    <div ref={graphic} aria-hidden="true" className="relative shrink-0 overflow-hidden rounded-2xl" style={{ width: size, height: size }}>
      {/* Decorative asset: the live status below carries the meaning. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={fallback} alt="" width={size} height={size} className="block h-full w-full" />
      {eligible && !paused && <MotionClip key={phase} phase={phase} loops={loops} />}
    </div>
    <span role="status" className="text-sm font-semibold text-ink">{label}</span>
    {eligible && (loops || paused) && <button type="button" onClick={() => setPaused(!paused)}
      className="min-h-11 rounded px-3 text-sm text-ink underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">
      {paused ? 'Resume animation' : 'Pause animation'}
    </button>}
  </div>;
}

function MotionClip({ phase, loops }: { phase: BrandMotionPhase; loops: boolean }) {
  const [ready, setReady] = useState(false);
  return <video className="pointer-events-none absolute inset-0 h-full w-full"
    style={{ opacity: ready ? 1 : 0 }} aria-hidden="true" tabIndex={-1}
    onPlaying={() => setReady(true)} onError={() => setReady(false)}
    src={base + '/' + phase + '.mp4'} muted playsInline autoPlay loop={loops} disablePictureInPicture />;
}
