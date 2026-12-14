'use client';
import { useState } from 'react';
import { formatZAR } from '@xtra/shared';
import { useAction, useApi, useClient } from './api';
import { Alert, Button, Card, Field, Input, MoneyInput, Select } from './components';

type Proof={id:string;name:string;source:'EMAIL'|'UPLOAD';created_at:string};
export function DisbursementEvidence({applicationId,reference}:{applicationId:string;reference?:string}){
 const client=useClient();
 const path='/disbursement-proof/'+applicationId;
 const data=useApi(c=>c.request<{proofs:Proof[];inbox:string|null}>('GET',path),[path]);
 const upload=useAction(async(form:HTMLFormElement)=>{
   await client.request('POST',path,new FormData(form));
   form.reset();
   await data.reload();
 });
 const download=useAction(async(proof:Proof)=>{
   const file=await client.blob(path+'/'+proof.id);
   const url=URL.createObjectURL(file);
   const link=document.createElement('a');link.href=url;link.download=proof.name;link.click();
   setTimeout(()=>URL.revokeObjectURL(url),1000);
 });
 return <Card className="space-y-3">
   <h2 className="font-bold">Proof of disbursement</h2>
   {data.data?.inbox&&reference&&<p className="text-sm">Email the receipt as an attachment to <strong>{data.data.inbox}</strong> with <strong>{reference}</strong> in the subject.</p>}
   {data.data&&!data.data.inbox&&<p className="text-sm text-muted">The proof-only inbox is awaiting setup. Upload receipts here.</p>}
   <form className="flex flex-wrap items-end gap-3" onSubmit={e=>{e.preventDefault();upload.run(e.currentTarget);}}>
     <Field label="PDF, JPG or PNG up to 4 MB"><Input name="file" type="file" required accept="application/pdf,image/jpeg,image/png"/></Field>
     <Button type="submit" size="sm" loading={upload.loading}>Attach proof</Button>
   </form>
   {(upload.error||data.error||download.error)&&<Alert tone="red">{upload.error||data.error||download.error}</Alert>}
   {data.data?.proofs.map(proof=><div key={proof.id} className="flex items-center justify-between gap-3 border-t pt-2 text-sm">
     <span className="min-w-0 truncate">{proof.name} · {proof.source==='EMAIL'?'Email':'Staff upload'}</span>
     <Button type="button" size="sm" variant="secondary" loading={download.loading} onClick={()=>download.run(proof)}>Download</Button>
   </div>)}
 </Card>;
}

export function RecordDisbursement({principal,reference,onRecord,busy,directOnly = false}:{principal:number;reference?:string;
 onRecord:(body:object)=>Promise<boolean>;busy:boolean;directOnly?:boolean}){
 const [route,setRoute]=useState(directOnly ? 'DIRECT_BANK' : 'WALLET_DEPOSIT');
 const [bankReference,setBankReference]=useState('');
 const [paidOn,setPaidOn]=useState('');
 const [amount,setAmount]=useState<number|null>(principal);
 const [confirmed,setConfirmed]=useState(false);
 const [note,setNote]=useState('');
 return <form className="space-y-3 rounded-xl border p-4" onSubmit={e=>{
   e.preventDefault();
   if(confirmed&&amount===principal)void onRecord({confirmed,route,bankReference,paidOn,amountCents:amount,note});
 }}>
   <h3 className="font-semibold">Record disbursement</h3>
   <p className="text-sm">Signed amount {formatZAR(principal)} · Application reference <strong>{reference}</strong></p>
   <Field label="Payment route"><Select value={route} onChange={e=>{setRoute(e.target.value);setConfirmed(false);}}>
     {!directOnly && <option value="WALLET_DEPOSIT">Lender deposit received for wallet credit</option>}
     <option value="DIRECT_BANK">Lender paid the applicant’s bank directly</option>
     {!directOnly && <option value="PLATFORM_BANK">XTRA-CASH paid the applicant from prefunded lender funds</option>}
   </Select></Field>
   <div className="grid gap-2 sm:grid-cols-3">
     <Field label="Bank payment reference"><Input required minLength={3} maxLength={80} value={bankReference} onChange={e=>setBankReference(e.target.value)}/></Field>
     <Field label="Amount paid"><MoneyInput cents={amount} onCents={setAmount}/></Field>
     <Field label="Payment date (SAST)"><Input type="date" required value={paidOn} onChange={e=>setPaidOn(e.target.value)}/></Field>
   </div>
   <Field label="Reconciliation note (optional)"><Input maxLength={1000} value={note} onChange={e=>setNote(e.target.value)}/></Field>
   <label className={`flex cursor-pointer items-start gap-3 rounded-xl border-2 p-3 text-sm ${confirmed?'border-green-600 bg-green-50':'border-violet-300 bg-white'}`}><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} aria-required="true" className="mt-0.5 h-5 w-5 shrink-0 accent-violet-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-700"/>
     {route==='WALLET_DEPOSIT'?'I verified the deposit cleared in the XTRA-CASH settlement account.':'I verified that the bank payment cleared to the applicant.'}</label>
   <Button type="submit" loading={busy} disabled={!confirmed||!paidOn||amount!==principal||bankReference.trim().length<3}>Record confirmed payment</Button>
 </form>;
}
