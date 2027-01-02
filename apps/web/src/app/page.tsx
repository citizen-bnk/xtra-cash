import type { Metadata } from 'next';
import LandingClient from './LandingClient';
import { campaignFor } from '@/lib/seasonal-home';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  alternates: { canonical: 'https://xtra-cash.com/' },
};

export default function LandingPage() {
  return <LandingClient initialCampaign={campaignFor(new Date())} />;
}
