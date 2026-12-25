'use client';
import { useEffect, useState } from 'react';
import { campaignFor, type Campaign } from './seasonal-home';

export function useSeasonalCampaign(initial: Campaign) {
  const [campaign,setCampaign] = useState(initial);
  useEffect(() => {
    const refresh = () => setCampaign(campaignFor(new Date()));
    const timer = window.setInterval(refresh,60*60*1000);
    document.addEventListener('visibilitychange',refresh);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange',refresh); };
  },[]);
  return campaign;
}
