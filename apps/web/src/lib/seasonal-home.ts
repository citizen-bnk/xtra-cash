export type Campaign = { key: string; eyebrow: string; title: string; subtitle: string; sectionTitle: string; sectionSubtitle: string; festive: boolean };

/** Calendar dates are evaluated in South African time so every channel changes on the same local day. */
export function campaignFor(date: Date): Campaign {
  const parts = new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Johannesburg',month:'numeric',day:'numeric'}).formatToParts(date);
  const month = Number(parts.find(part=>part.type==='month')?.value);
  const day = Number(parts.find(part=>part.type==='day')?.value);
  if (month === 12 && day === 26) return {
    key:'boxing-day',eyebrow:'Boxing Day with XTRA-CASH',title:'A little more room for what matters.',
    subtitle:'Take a breath after the celebrations. Keep your next money move clear, and tell us which bills you need to pay.',
    sectionTitle:'Make the most of the day ahead.',sectionSubtitle:'Explore cash options with clear costs and track each biller request as we work on it.',festive:true,
  };
  if (month === 12 && day >= 24 && day <= 25) return {
    key:'christmas',eyebrow:'A little room to breathe this Christmas',title:'Make room for the moments that matter.',
    subtitle:'Keep the celebrations warm and your money decisions clear. Explore cash options and tell us which bills you need to pay.',
    sectionTitle:'Care for today. Plan for tomorrow.',sectionSubtitle:'Check your options, track biller requests and see the cost before accepting any credit.',festive:true,
  };
  if ((month === 12 && day === 31) || (month === 1 && day === 1)) return {
    key:'new-year',eyebrow:'A fresh start',title:'Step into the new year with a plan.',
    subtitle:'See your money clearly, explore affordable cash options and keep track of bills you need to pay.',
    sectionTitle:'Start the year in control.',sectionSubtitle:'Review your options and keep every biller request in one place.',festive:true,
  };
  const holidays: Record<string,{name:string;title:string}> = {
    '3-21':{name:'Human Rights Day',title:'Opportunity starts with dignity.'},
    '4-27':{name:'Freedom Day',title:'Make room for your next step.'},
    '5-1':{name:'Workers’ Day',title:'Here’s to the work that moves us forward.'},
    '6-16':{name:'Youth Day',title:'The future deserves room to grow.'},
    '8-9':{name:'Women’s Day',title:'Celebrate the women who move us forward.'},
    '9-24':{name:'Heritage Day',title:'Make room for the stories we share.'},
    '12-16':{name:'Day of Reconciliation',title:'A day to move forward together.'},
  };
  const holiday = holidays[`${month}-${day}`];
  if (holiday) return {
    key:`holiday-${month}-${day}`,eyebrow:holiday.name,title:holiday.title,
    subtitle:'Celebrate the day with the people who matter. Explore cash options with clear terms and keep track of the bills you need to pay.',
    sectionTitle:'Keep what matters in focus.',sectionSubtitle:'See your options and track every biller request in one place.',festive:true,
  };
  return {
    key:'standard',eyebrow:'Cash options and bills',title:'Put out the fire.',
    subtitle:'Money trouble spreads fast. XTRA-CASH helps you find a clear way forward.',
    sectionTitle:'Tap. Covered. Fire out.',sectionSubtitle:'Explore cash options from matched lenders and keep track of the bills you need to pay.',festive:false,
  };
}
