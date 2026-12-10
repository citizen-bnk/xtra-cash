'use client';
import Link from 'next/link';
import { useState } from 'react';
import { formatZAR } from '@xtra/shared';
import { Alert, Button, Card, Field, Input, Loading, Modal, PageHeader, RecordLine, useAction, useApi, useClient } from '@xtra/ui';

type Notice={ id:string; loan_id:string; accepted_at:string; outstanding_cents:number; terms:Array<{id:string;amount_cents:number;due_date:string}> };

export default function CollectionsPage(){
 const client=useClient();
 const queue=useApi(c=>c.request<Notice[]>('GET','/wallet-recovery/notices'));
 const [selected,setSelected]=useState<Notice|null>(null);
 const save=useAction(async(form:HTMLFormElement)=>{
   if(!selected)return;
   const fields=new FormData(form);
   const deliveredAt=new Date(String(fields.get('deliveredAt'))+':00+02:00').toISOString();
   await client.request('POST','/wallet-recovery/notices/'+selected.id,{reference:String(fields.get('reference')),deliveredAt,confirmed:fields.has('confirmed')});
   setSelected(null);await queue.reload();
 });
 return <div className="space-y-4">
   <PageHeader title="Repayments & collections" subtitle="Review arrears and record delivery of wallet repayment notices." actions={<Link className="font-semibold text-brand-purple underline" href="/loans?status=IN_ARREARS">View loans in arrears</Link>}/>
   {queue.error&&<Alert tone="red">{queue.error}</Alert>}
   {queue.loading&&!queue.data&&<Loading/>}
   <Card className="space-y-3">{queue.data?.map(row=><RecordLine key={row.id} title={'Loan '+row.loan_id}
     description={'Authorised '+new Date(row.accepted_at).toLocaleDateString('en-ZA')} value={formatZAR(row.outstanding_cents)}
     actions={<Button type="button" size="sm" variant="secondary" onClick={()=>setSelected(row)}>Record notice</Button>}/>)}
   {queue.data?.length===0&&<p className="text-sm text-muted">No authorisations are awaiting notice.</p>}
   </Card>
   {selected&&<Modal open title="Record delivery of written repayment notice" onClose={()=>{if(!save.loading)setSelected(null);}}>
     <form className="space-y-3" onSubmit={e=>{e.preventDefault();save.run(e.currentTarget);}}>
       <p className="text-sm">Use the approved written notice and retain proof of delivery. Review the borrower-authorised dates and amounts below.</p>
       <ul className="max-h-40 space-y-1 overflow-auto text-sm">{selected.terms.map(term=><li key={term.id}>{new Date(term.due_date).toLocaleDateString('en-ZA',{timeZone:'Africa/Johannesburg'})} · {formatZAR(term.amount_cents)}</li>)}</ul>
       <Field label="Notice delivery evidence reference"><Input name="reference" required minLength={5} maxLength={220}/></Field>
       <Field label="Date and time delivered (SAST)"><Input required name="deliveredAt" type="datetime-local"/></Field>
       <label className="flex items-start gap-2 text-sm"><input required name="confirmed" type="checkbox"/>I verified that this notice was delivered for this authorisation.</label>
       {save.error&&<Alert tone="red">{save.error}</Alert>}
       <Button type="submit" loading={save.loading}>Record delivery</Button>
     </form>
   </Modal>}
 </div>;
}
