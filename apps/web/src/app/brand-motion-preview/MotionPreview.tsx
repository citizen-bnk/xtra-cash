'use client';
import { useEffect, useState } from 'react';
import { brandMotion, type BrandMotionPhase } from '@xtra/shared';
import { BrandMotion, Button } from '@xtra/ui';

export function MotionPreview() {
  const [phase, setPhase] = useState<BrandMotionPhase>('burning');
  useEffect(() => {
    if (phase !== 'cooling') return;
    const timer = window.setTimeout(() => setPhase('frozen'), 1400);
    return () => window.clearTimeout(timer);
  }, [phase]);
  return <main className="mx-auto max-w-xl space-y-5 px-6 py-12">
    <h1 className="font-display text-4xl font-bold text-ink">Put Out the Fire</h1>
    <p className="text-muted">Internal preview. This simulation does not start any payment, verification or other request.</p>
    <section className="rounded-3xl border border-line bg-white p-6">
      <BrandMotion phase={phase} label={brandMotion[phase].previewLabel} size={176} />
    </section>
    {phase === 'burning'
      ? <Button onClick={() => setPhase('cooling')}>Simulate processing</Button>
      : <Button variant="secondary" onClick={() => setPhase('burning')}>Reset to idle</Button>}
  </main>;
}
