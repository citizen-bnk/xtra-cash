import { Redirect } from 'expo-router';
import { useEffect, useState } from 'react';
import { brandMotion, type BrandMotionPhase } from '@xtra/shared';
import { BrandMotion, brandMotionEnabled } from '../src/BrandMotion';
import { Button, Card, H2, Muted, Screen } from '../src/ui';

export default function BrandMotionPreview() {
  const [phase, setPhase] = useState<BrandMotionPhase>('burning');
  useEffect(() => {
    if (phase !== 'cooling') return;
    const timer = setTimeout(() => setPhase('frozen'), 1400);
    return () => clearTimeout(timer);
  }, [phase]);
  if (!brandMotionEnabled) return <Redirect href="/" />;
  return <Screen>
    <H2>Put Out the Fire</H2>
    <Muted>Internal preview. This simulation does not start any payment, verification or other request.</Muted>
    <Card>
      <BrandMotion phase={phase} label={brandMotion[phase].previewLabel} size={176} />
    </Card>
    {phase === 'burning' && <Button title="Simulate processing" onPress={() => setPhase('cooling')} />}
    {phase !== 'burning' && <Button title="Reset to idle" variant="secondary" onPress={() => setPhase('burning')} />}
  </Screen>;
}
