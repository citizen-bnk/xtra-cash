import LandingClient from './LandingClient';
import { campaignFor } from '@/lib/seasonal-home';

export const dynamic = 'force-dynamic';

export default function LandingPage() {
  return <LandingClient initialCampaign={campaignFor(new Date())} />;
}
