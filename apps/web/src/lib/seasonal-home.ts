export type Campaign = { key: string; eyebrow: string; title: string; subtitle: string; sectionTitle: string; sectionSubtitle: string; festive: boolean };

/** Calendar dates are evaluated in South African time so every channel changes on the same local day. */
export function campaignFor(date: Date): Campaign {
  const parts = new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Johannesburg',year:'numeric',month:'numeric',day:'numeric'}).formatToParts(date);
  const year = Number(parts.find(part=>part.type==='year')?.value);
  const month = Number(parts.find(part=>part.type==='month')?.value);
  const day = Number(parts.find(part=>part.type==='day')?.value);
  if (month === 12 && day === 26) return {
    key:'day-of-goodwill',eyebrow:'Boxing Day · Day of Goodwill',title:'A little more room for what matters.',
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
  const holidays: Record<string,{name:string;title:string;subtitle:string;sectionTitle:string;sectionSubtitle:string}> = {
    '1-1':{name:'New Year’s Day',title:'Step into the new year with a plan.',subtitle:'See your money clearly, explore affordable cash options and keep track of bills you need to pay.',sectionTitle:'Start the year in control.',sectionSubtitle:'Review your options and keep every biller request in one place.'},
    '3-21':{name:'Human Rights Day',title:'Opportunity starts with dignity.',subtitle:'Celebrate dignity, choice and the people who make our communities stronger.',sectionTitle:'Keep your choices clear.',sectionSubtitle:'Explore available services and review their terms before you decide.'},
    '4-27':{name:'Freedom Day',title:'Make room for your next step.',subtitle:'Celebrate the choices that move us forward. Explore XTRA-CASH services with clear terms.',sectionTitle:'Your next step, clearly set out.',sectionSubtitle:'See available options and follow each biller request.'},
    '5-1':{name:'Workers’ Day',title:'Here’s to the work that moves us forward.',subtitle:'Recognising the people and effort behind every working day. Keep your money choices clear.',sectionTitle:'Keep everyday plans moving.',sectionSubtitle:'Review available options and track the bills that need attention.'},
    '6-16':{name:'Youth Day',title:'The future deserves room to grow.',subtitle:'Celebrate young people shaping what comes next. Make informed choices with clear terms.',sectionTitle:'Keep your goals in focus.',sectionSubtitle:'Explore available services and see what each step involves.'},
    '8-9':{name:'National Women’s Day',title:'Celebrate the women who move us forward.',subtitle:'Today we celebrate women’s strength, work and leadership across our communities.',sectionTitle:'Make room for what matters.',sectionSubtitle:'Explore services with clear terms and keep bill requests in view.'},
    '9-24':{name:'Heritage Day',title:'Make room for the stories we share.',subtitle:'Celebrate the people, places and traditions that make South Africa home.',sectionTitle:'Keep what matters in focus.',sectionSubtitle:'See your options and track every biller request in one place.'},
    '12-16':{name:'Day of Reconciliation',title:'A day to move forward together.',subtitle:'Wishing South Africa a thoughtful day of connection, respect and shared hope.',sectionTitle:'Keep moving forward, together.',sectionSubtitle:'See available services and track your requests in one place.'},
    ...(year===2027?{
      '3-22':{name:'Human Rights Day observed',title:'Opportunity starts with dignity.',subtitle:'Celebrate dignity, choice and the people who make our communities stronger.',sectionTitle:'Keep your choices clear.',sectionSubtitle:'Explore available services and review their terms before you decide.'},
      '3-26':{name:'Good Friday',title:'Make room for a moment of calm.',subtitle:'Wishing you a peaceful long weekend. Keep everyday money decisions clear and take your time.',sectionTitle:'A calmer view of what’s next.',sectionSubtitle:'See available options and track bill requests in one place.'},
      '3-29':{name:'Family Day',title:'Make room for the people who matter.',subtitle:'Enjoy time together and keep everyday costs in view with clear, considered choices.',sectionTitle:'Care for today. Plan for tomorrow.',sectionSubtitle:'Review your options and keep bill requests easy to follow.'},
      '12-27':{name:'Day of Goodwill observed',title:'Carry a little goodwill forward.',subtitle:'Wishing you a restful day with the people who matter. Keep your next money move clear.',sectionTitle:'Make the most of the day ahead.',sectionSubtitle:'Explore available services and track each biller request.'},
    }:{}),
  };
  const holiday = holidays[`${month}-${day}`];
  if (holiday) return {
    key:`holiday-${month}-${day}`,eyebrow:holiday.name,title:holiday.title,subtitle:holiday.subtitle,
    sectionTitle:holiday.sectionTitle,sectionSubtitle:holiday.sectionSubtitle,festive:true,
  };
  return {
    key:'standard',eyebrow:'Cash options and bills',title:'Put out the fire.',
    subtitle:'Money trouble spreads fast. XTRA-CASH helps you find a clear way forward.',
    sectionTitle:'Tap. Covered. Fire out.',sectionSubtitle:'Explore cash options from matched lenders and keep track of the bills you need to pay.',festive:false,
  };
}
