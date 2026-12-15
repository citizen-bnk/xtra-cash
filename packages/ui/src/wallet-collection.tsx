'use client';
import { useEffect, useState } from 'react';
import { Alert, Button, Modal } from './components';
import { RecordActions } from './record-actions';
import { useAction, useClient, useToast } from './api';

type Attempt = { id:string; source:string; status:string; overdue_cents:number; collected_cents:number; created_at:string; next_attempt_at:string; failure_reason:string|null };
const money = (n:number) => new Intl.NumberFormat('en-ZA',{style:'currency',currency:'ZAR'}).format(n/100);
export function WalletCollectionAction({ loanId, onCollected, openHistory = false }: { loanId:string; onCollected:()=>void; openHistory?:boolean }) {
  const [view,setView] = useState<'collect'|'history'|null>(null);
  const [history,setHistory] = useState<Attempt[]>([]);
  const client=useClient(), toast=useToast();
  const load=useAction(async()=> {
    const rows=await client.request<Attempt[]>('GET','/wallet-recovery/loans/'+loanId+'/history');
    setHistory(rows); setView('history');
  });
  useEffect(()=>{ if(openHistory) void load.run(); },[openHistory,loanId]);
  const collect=useAction(async()=> {
    const result=await client.request<{skipped:boolean;reason?:string;status?:string;collectedCents?:number}>('POST','/wallet-recovery/loans/'+loanId+'/collect',{confirmed:true});
    toast(result.skipped ? result.reason ?? 'Collection already queued' : 'Collection '+(result.status??'checked').toLowerCase().replaceAll('_',' '));
    setView(null); onCollected();
  });
  return <>
    <RecordActions label="Collection actions" actions={[
      {label:'Run collection',onSelect:()=>setView('collect')},
      {label:'View collection history',onSelect:()=>{void load.run();}},
    ]}/>
    {load.error && <span role="alert" className="text-xs text-red-700">{load.error}</span>}
    {view==='collect' && <Modal open title="Run collection?" onClose={()=>{if(!collect.loading)setView(null);}}>
      <div className="space-y-4">
        <p className="text-sm">Check the overdue amount and collect from the borrower’s wallet where an active authorisation permits it. The borrower will receive a payment request if money remains due.</p>
        {collect.error && <Alert tone="red">{collect.error}</Alert>}
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={()=>setView(null)}>Cancel</Button>
        <Button loading={collect.loading} onClick={()=>collect.run()}>Confirm collection</Button></div>
      </div>
    </Modal>}
    {view==='history' && <Modal open title="Collection history" onClose={()=>setView(null)}>
      <div className="space-y-3">{!history.length && <p className="text-sm">No collection attempts yet.</p>}
      {history.map(a=><div key={a.id} className="rounded-xl border border-line p-3 text-sm">
        <div className="flex justify-between gap-2 font-semibold"><span>{a.status.replaceAll('_',' ')}</span><span>{money(a.collected_cents)} collected</span></div>
        <p>{new Date(a.created_at).toLocaleString('en-ZA',{timeZone:'Africa/Johannesburg'})} · {a.source.toLowerCase()}</p>
        <p>Overdue {money(a.overdue_cents)}</p>
        {a.failure_reason && <p className="text-amber-800">{a.failure_reason}</p>}
        {a.status!=='COLLECTED' && <p>Next check {new Date(a.next_attempt_at).toLocaleString('en-ZA',{timeZone:'Africa/Johannesburg'})}</p>}
      </div>)}</div>
    </Modal>}
  </>;
}
