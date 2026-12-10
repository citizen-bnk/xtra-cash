'use client';

import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { Alert, Loading, useLaunchStatus } from '@xtra/ui';
import { NearbyOffers } from '@/components/NearbyOffers';

export default function NearbyPage() {
  const launch = useLaunchStatus();
  const mode = launch?.nearbyStores;
  if (!mode) return <Loading />;
  if (mode === 'HIDDEN') return <main className="mx-auto max-w-xl p-5"><Link href="/app" className="text-sm font-semibold text-purple-800">Back to home</Link></main>;
  if (mode !== 'LIVE') return <main className="mx-auto max-w-xl space-y-4 p-5"><Link href="/app" className="inline-flex items-center gap-2 text-sm font-semibold text-purple-800"><ArrowLeft size={16} /> Home</Link><Alert tone="amber">Nearby offers {mode === 'OFF' ? 'are coming soon.' : 'are temporarily unavailable.'}</Alert></main>;
  return <section className="mx-auto max-w-2xl space-y-4">
    <Link href="/app" className="inline-flex items-center gap-2 text-sm font-semibold text-purple-800"><ArrowLeft size={16} /> Home</Link>
    <NearbyOffers />
  </section>;
}
