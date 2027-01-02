'use client';
import { Card, Loading, useApi } from '@xtra/ui';
import { FIRE_FILES_CHANNELS, FIRE_FILES_EPISODES, fireFilesLink } from '@xtra/shared';
type Report={days:number;rows:{channel:string;episode:number;visits:number}[];source:string};
export function FireFilesPanel({days,busy,register}:{days:number;busy:boolean;register:()=>void}){
 const report=useApi(c=>c.request<Report>('GET','/admin/growth/fire-files',undefined,{days}),[days]);
 const rows=report.data?.rows;
 return <Card>
  <h2 className="font-bold">Go-to-market · Fire Files organic rollout</h2>
  <p className="mt-2 text-sm text-slate-600">January 3–16 cross-channel calendar; YouTube episodes 01 and 02 run early. Household and business themes alternate. This is a planning register, not the automatic publishing queue. Confirm actual publication in each provider dashboard.</p>
  <button className="mt-3 rounded-lg bg-[#5c2394] px-3 py-2 text-sm font-bold text-white disabled:opacity-50" disabled={busy} onClick={register}>Create zero-budget channel drafts</button>
  <p className="mt-2 text-xs text-slate-500">Safe to repeat; no posts created or activated. Use the existing campaign register for verified daily provider impressions, clicks, installs and spend. Platform registrations and loan applications remain unattributed.</p>
  {report.error?<p role="status" className="mt-2 text-sm">Tagged landing report unavailable. No figures inferred.</p>:!rows?<Loading/>:<p className="mt-3 text-sm font-semibold">{rows.length?rows.reduce((a,r)=>a+r.visits,0)+' tagged landing renders':'No tagged landing counts recorded'} · {days} days</p>}
  <p className="mt-1 text-xs text-slate-500">{report.data?.source||'Tagged landing counts are not unique visitors or conversions. No pre-launch attribution is inferred.'}</p>
  <div className="mt-4 overflow-x-auto">
   <table className="w-full min-w-[740px] text-left text-sm">
    <thead><tr className="border-b"><th className="p-2">Episode / SAST date</th><th className="p-2">Publication checkpoint</th>{FIRE_FILES_CHANNELS.map(channel=><th className="p-2 capitalize" key={channel}>{channel}</th>)}</tr></thead>
    <tbody>{FIRE_FILES_EPISODES.map(({episode,day,title})=><tr className="border-b align-top" key={episode}>
     <td className="p-2 font-semibold">{String(episode).padStart(2,'0')} · {day}<br/><span className="text-xs text-slate-500">{title}</span></td>
     <td className="p-2 text-xs">{episode===1?<a className="underline text-purple-800" href="https://www.youtube.com/watch?v=wZJ6Sk_G9VY" target="_blank" rel="noreferrer">YouTube live (Jan 2 record)</a>:episode===2?<a className="underline text-purple-800" href="https://www.youtube.com/watch?v=U9sY4KBQ7H4" target="_blank" rel="noreferrer">YouTube scheduled 10:00 SAST (Jan 2 record)</a>:'Planned · verify in provider'}</td>
     {FIRE_FILES_CHANNELS.map(channel=><td className="p-2" key={channel}><button className="underline text-purple-800" onClick={()=>void navigator.clipboard.writeText(fireFilesLink(channel,episode))} aria-label={`Copy ${channel} episode ${episode} tracking link`}>Copy link</button><p className="text-xs text-slate-500">{rows?rows.find(r=>r.episode===episode&&r.channel===channel)?.visits??'—':'—'} renders</p></td>)}
    </tr>)}</tbody>
   </table>
  </div>
  <p className="mt-2 text-xs text-slate-500">A dash means no recorded count, not a confirmed zero or unpublished post. Published/scheduled evidence above is a historical checkpoint, not a live status feed. Facebook, LinkedIn, Instagram and TikTok publishing remains manual.</p>
 </Card>;
}
