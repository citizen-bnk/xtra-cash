import LandingClient from './LandingClient';
import { campaignFor } from '@/lib/seasonal-home';
import type { Metadata } from 'next';

export const metadata: Metadata = { alternates: { canonical: '/' } };

export const dynamic = 'force-dynamic';

export default function LandingPage() {
  return <LandingClient initialCampaign={campaignFor(new Date())} />;
}
