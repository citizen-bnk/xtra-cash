'use client';
import { useState } from 'react';
import { useApi,useAuth,Card,PageHeader,Loading,Alert } from '@xtra/ui';
export default function FeedbackPage(){
 const {client}=useAuth(); const r=useApi(c=>c.request<{id:string;question:string}[]>('GET','/growth/feedback'));
 const [busy,setBusy]=useState(false),[note,setNote]=useState('');
 async function answer(id:string,rating:number){setBusy(true);setNote('');try{await client.request('POST','/growth/feedback/'+id,{rating});setNote('Thank you for your feedback.');await r.reload();}catch(e){setNote(e instanceof Error?e.message:'Unable to save feedback');}finally{setBusy(false);}}
 if(r.error)return <Alert tone="red" title="Feedback unavailable">{r.error}</Alert>;if(!r.data)return <Loading/>;
 return <div className="space-y-4"><PageHeader title="Help improve XTRA-CASH" subtitle="Optional feedback. Your rating does not affect access to credit."/><p role="status">{note}</p>{r.data.map(s=><Card key={s.id}><h2 className="font-bold">{s.question}</h2><p className="text-sm">1 = very dissatisfied, 5 = very satisfied</p><div className="flex gap-2 mt-3">{[1,2,3,4,5].map(n=><button key={n} disabled={busy} onClick={()=>answer(s.id,n)} className="rounded-lg border px-4 py-2 font-bold">{n}</button>)}</div></Card>)}{!r.data.length&&<p>No outstanding surveys.</p>}</div>;
}
