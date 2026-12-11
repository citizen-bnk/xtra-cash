'use client';

import { useEffect } from 'react';
import { createPortal } from 'react-dom';

function playChime() {
  try {
    const AudioContextCtor = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextCtor) return;
    const context = new AudioContextCtor();
    void context.resume();
    const now = context.currentTime;
    [659.25, 783.99, 1046.5].forEach((frequency, index) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, now + index * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.12, now + index * 0.11 + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + index * 0.11 + 0.42);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(now + index * 0.11);
      oscillator.stop(now + index * 0.11 + 0.44);
    });
    window.setTimeout(() => { void context.close(); }, 1200);
  } catch { /* Sound is optional; the visual celebration remains. */ }
}

export function CelebrationEffects({ success = false, chime = false, fullScreen = false }: { success?: boolean; chime?: boolean; fullScreen?: boolean }) {
  useEffect(() => { if (success && chime) playChime(); }, [success, chime]);
  const layer = <div aria-hidden="true" className={`pointer-events-none ${fullScreen ? 'fixed inset-0 z-[100]' : 'absolute inset-0 z-10'} overflow-hidden`}>
    {Array.from({ length: 26 }, (_, i) => <span key={i} className={`xc-celebration-piece ${i % 2 ? 'xc-celebration-silver' : 'xc-celebration-gold'}`} style={{ left: `${(i * 37 + 7) % 100}%`, animationDelay: `${(i % 8) * 0.055}s`, transform: `rotate(${i * 31}deg)` }} />)}
    {success && <span className={`xc-success-mark ${fullScreen ? '!top-[38%]' : ''}`}><svg viewBox="0 0 48 48"><path d="m13 25 7.5 7.5L36 16" /></svg></span>}
    <style>{`
      @keyframes xc-confetti-fall { 0% { opacity: 0; translate: 0 -18px; } 8% { opacity: 1; } 100% { opacity: 0; translate: 12px 115vh; } }
      @keyframes xc-check-pop { 0% { scale: .25; opacity: 0; } 65% { scale: 1.15; opacity: 1; } 100% { scale: 1; opacity: 1; } }
      @keyframes xc-check-draw { to { stroke-dashoffset: 0; } }
      @keyframes xc-check-glow { 0%,100% { box-shadow: 0 0 0 0 rgba(34,197,94,.35), 0 0 18px rgba(34,197,94,.5); } 50% { box-shadow: 0 0 0 10px rgba(34,197,94,0), 0 0 28px rgba(34,197,94,.75); } }
      .xc-celebration-piece { position:absolute; top:-10px; width:7px; height:11px; border-radius:2px; opacity:0; animation:xc-confetti-fall 3.7s ease-out forwards; }
      .xc-celebration-gold { background:linear-gradient(135deg,#fff0a3,#d5a52d); }
      .xc-celebration-silver { background:linear-gradient(135deg,#fff,#aeb8c5); }
      .xc-success-mark { position:absolute; top:16px; left:50%; display:grid; width:54px; height:54px; place-items:center; border:3px solid #bbf7d0; border-radius:50%; background:linear-gradient(145deg,#22c55e,#087443); animation:xc-check-pop .48s cubic-bezier(.2,.8,.2,1) both,xc-check-glow 1.8s ease-in-out .48s 2; transform:translateX(-50%); }
      .xc-success-mark svg { width:34px; height:34px; }
      .xc-success-mark path { fill:none; stroke:#fff; stroke-width:5; stroke-linecap:round; stroke-linejoin:round; stroke-dasharray:34; stroke-dashoffset:34; animation:xc-check-draw .35s ease-out .35s forwards; }
      @media (prefers-reduced-motion: reduce) { .xc-celebration-piece,.xc-success-mark,.xc-success-mark path { animation:none !important; opacity:1; scale:1; stroke-dashoffset:0; } }
    `}</style>
  </div>;
  if (fullScreen && typeof document !== 'undefined') return createPortal(layer, document.body);
  return layer;
}
