import { useEffect, useState } from 'react';

type Campaign = { key: string; eyebrow: string; title: string; subtitle: string; sectionTitle: string; sectionSubtitle: string; festive: boolean };

/** Calendar dates are evaluated in South African time so every channel changes on the same local day. */
export function campaignFor(date: Date): Campaign {
  const parts = new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Johannesburg',month:'numeric',day:'numeric'}).formatToParts(date);
  const month = Number(parts.find(part=>part.type==='month')?.value);
  const day = Number(parts.find(part=>part.type==='day')?.value);
  if (month === 12 && day <= 26) return {
    key:'christmas',eyebrow:'A little room to breathe this Christmas',title:'Make room for the moments that matter.',
    subtitle:'Keep the celebrations warm and your money decisions clear. Explore cash options and tell us which bills you need to pay.',
    sectionTitle:'Care for today. Plan for tomorrow.',sectionSubtitle:'Check your options, track biller requests and see the cost before accepting any credit.',festive:true,
  };
  if ((month === 12 && day >= 27) || (month === 1 && day <= 7)) return {
    key:'new-year',eyebrow:'A fresh start',title:'Step into the new year with a plan.',
    subtitle:'See your money clearly, explore affordable cash options and keep track of bills you need to pay.',
    sectionTitle:'Start the year in control.',sectionSubtitle:'Review your options and keep every biller request in one place.',festive:true,
  };
  if (month === 6 || month === 7 || month === 8) return {
    key:'winter',eyebrow:'Winter with XTRA-CASH',title:'Keep a little warmth in your plans.',
    subtitle:'When winter costs add up, explore affordable cash options and keep track of the bills that matter.',
    sectionTitle:'Stay ready for winter costs.',sectionSubtitle:'Review your options with clear terms and a view of what comes next.',festive:false,
  };
  if (month === 9 || month === 10 || month === 11) return {
    key:'spring',eyebrow:'A fresh season',title:'Make room for what comes next.',
    subtitle:'Refresh your plans with clear cash options and an easier way to track the bills you need to pay.',
    sectionTitle:'A fresh view of your money.',sectionSubtitle:'Explore your options and stay on top of each request.',festive:false,
  };
  if (month === 3 || month === 4 || month === 5) return {
    key:'autumn',eyebrow:'Plan ahead this season',title:'Keep your plans moving.',
    subtitle:'See your options clearly and keep track of the everyday bills that need your attention.',
    sectionTitle:'A clearer path through everyday costs.',sectionSubtitle:'Check affordability and keep your biller requests in one place.',festive:false,
  };
  return {
    key:'summer',eyebrow:'Summer with XTRA-CASH',title:'More clarity for the days ahead.',
    subtitle:'Explore cash options with clear terms and track the bills you need to pay.',
    sectionTitle:'Keep your plans in view.',sectionSubtitle:'Know your options before you commit.',festive:false,
  };
}

export function useSeasonalCampaign() {
  const [campaign,setCampaign] = useState(() => campaignFor(new Date()));
  useEffect(() => {
    const refresh = () => setCampaign(campaignFor(new Date()));
    const timer = window.setInterval(refresh,60*60*1000);
    document.addEventListener('visibilitychange',refresh);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange',refresh); };
  },[]);
  return campaign;
}
