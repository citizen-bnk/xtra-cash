'use client';
import { useState } from 'react';
import { Alert, Card } from './components';
import { useApi } from './api';

type Summary={
 counts:{contracts:number;awaiting:number;completed:number;unread:number;incoming:number};
 contracts:{id:string;lenderId:string;name:string;version:string;status:string;needsMe:boolean}[];
 emails:{id:string;lenderId:string;name:string;subject:string;sender:string|null;createdAt:string;read:boolean}[];
 activities:{label:string;status:'COMPLETED'|'OUTSTANDING';detail:string;target:string}[];
};
export function WorkspaceDashboard({scope,lenderId}:{scope:'office'|'lender';lenderId?:string}) {
 const path=scope==='lender'?'/workspace/lender':lenderId?'/workspace/office/lenders/'+lenderId:'/workspace/office';
 const data=useApi(c=>c.request<Summary>('GET',path),[path]);
 const [tab,setTab]=useState<'contracts'|'emails'|null>(null);
 if(data.error)return <Alert tone="amber">{data.error}</Alert>;
 if(!data.data)return null;
 const s=data.data;
 const cards=[
  {key:'contracts' as const,label:'Contracts to sign',value:s.counts.awaiting,tone:'bg-amber-100 text-amber-900'},
  {key:'contracts' as const,label:'Signed contracts',value:s.counts.completed,tone:'bg-emerald-100 text-emerald-900'},
  {key:'emails' as const,label:'Unread emails',value:s.counts.unread,tone:'bg-violet-100 text-violet-900'},
  {key:'emails' as const,label:'Incoming emails',value:s.counts.incoming,tone:'bg-sky-100 text-sky-900'},
 ];
 return <Card className="space-y-3">
  <div className="flex items-center justify-between gap-2"><h2 className="font-bold">Contracts & inbox</h2>
   <button className="text-xs font-semibold text-brand-purple" onClick={()=>void data.reload()}>Refresh</button></div>
  <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">{cards.map(c=><button key={c.label} type="button"
   onClick={()=>setTab(tab===c.key?null:c.key)} aria-expanded={tab===c.key}
   className="rounded-xl border border-line p-3 text-left hover:border-violet-400">
   <span className={'inline-block rounded-full px-2 py-0.5 text-xs font-semibold '+c.tone}>{c.label}</span>
   <span className="mt-1 block text-2xl font-bold tabular-nums">{c.value}</span>
  </button>)}</div>
  {tab==='contracts'&&<div className="divide-y divide-line">
   {!s.contracts.length&&<p className="py-2 text-sm text-muted">No current contracts.</p>}
   {s.contracts.map(c=><a key={c.id} href={scope==='lender'?'/lender/accreditation#agency-agreement':'/lenders/'+c.lenderId+'#agency-agreement'}
    className="flex items-center justify-between gap-2 py-2 text-sm"><span className="min-w-0 truncate font-semibold">{c.name} · {c.version}</span>
    <span className="shrink-0 text-xs text-muted">{c.needsMe?'Sign now':c.status.toLowerCase()}</span><span>›</span></a>)}
   {scope==='office'&&<a href="/legal-agreements" className="block py-2 text-sm font-semibold text-brand-purple">All agreements ›</a>}
  </div>}
  {tab==='emails'&&<div className="divide-y divide-line">
   {!s.emails.length&&<p className="py-2 text-sm text-muted">No incoming emails.</p>}
   {s.emails.map(m=><a key={m.id} href={scope==='lender'?'/lender/inbox?case='+m.lenderId+'&message='+m.id:'/partner-inboxes?case='+m.lenderId+'&message='+m.id}
    className="flex items-center gap-2 py-2 text-sm"><span className="min-w-0 flex-1"><span className={'block truncate '+(!m.read?'font-bold':'font-medium')}>{m.subject}</span>
    <span className="block truncate text-xs text-muted">{m.name} · {m.sender}</span></span><span>›</span></a>)}
   <a href={scope==='lender'?'/lender/inbox':'/partner-inboxes'+(lenderId?'?case='+lenderId:'')} className="block py-2 text-sm font-semibold text-brand-purple">Open inbox ›</a>
  </div>}
 </Card>;
}

export function LenderActivitySummary({lenderId}:{lenderId:string}) {
 const data=useApi(c=>c.request<Summary>('GET','/workspace/office/lenders/'+lenderId),[lenderId]);
 const [filter,setFilter]=useState<'OUTSTANDING'|'COMPLETED'|'ALL'|null>(null);
 if(data.error)return <Alert tone="amber">{data.error}</Alert>;
 if(!data.data)return null;
 const items=data.data.activities;
 const completed=items.filter(i=>i.status==='COMPLETED').length;
 const cards=[{label:'Outstanding',value:items.length-completed,key:'OUTSTANDING' as const},
  {label:'Completed',value:completed,key:'COMPLETED' as const},{label:'Total activities',value:items.length,key:'ALL' as const}];
 return <Card className="space-y-3">
  <h2 className="font-bold">Onboarding progress</h2>
  <div className="grid grid-cols-3 gap-2">{cards.map(c=><button key={c.key} type="button" aria-expanded={filter===c.key}
   onClick={()=>setFilter(filter===c.key?null:c.key)} className={'rounded-xl border p-2 text-left sm:p-3 '+(filter===c.key?'border-violet-500 bg-violet-50 text-violet-950':'border-line')}>
   <span className="block text-xs font-semibold">{c.label}</span><span className="text-xl font-bold tabular-nums">{c.value}</span>
  </button>)}</div>
  <div className="h-1.5 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuenow={completed} aria-valuemin={0} aria-valuemax={items.length}>
   <div className="h-full rounded-full bg-emerald-500" style={{width:(items.length?completed/items.length*100:0)+'%'}}/></div>
  {filter&&<div className="divide-y divide-line">{items.filter(i=>filter==='ALL'||i.status===filter).map(i=><a key={i.label} href={'#'+i.target}
   className="flex items-center justify-between gap-2 py-2 text-sm"><span>{i.label}</span><span className="text-xs text-muted">{i.detail.toLowerCase()} ›</span></a>)}
   {!items.some(i=>filter==='ALL'||i.status===filter)&&<p className="py-2 text-sm text-muted">No activities in this group.</p>}</div>}
 </Card>;
}
