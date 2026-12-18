'use client';
import { useEffect, useState } from 'react';
import { ExternalLink, FileText, Upload } from 'lucide-react';
import Link from 'next/link';
import { Alert, Badge, Button, Card, Field, Input, Loading, StatusBadge, useAction, useApi, useAuth, useToast } from '@xtra/ui';

type Agreement={id:string;agreement_type:string;title:string;version:string;status:string;original_name:string|null;source_link:string|null;signed_by:string|null;signed_at:string|null;notes:string;created_at:string;file_url:string|null};
type LiveAgreement={id:string;version:string;issued_at:string;superseded_at:string|null;signatures:number;downloads:number;withdrawal_reason:string|null};
type ProviderCase={id:string;provider_name:string;platform_name:string;status:string;provider_reference:string|null;next_action:string;referral_ready:boolean};
const types=[
  ['NDA_NON_CIRCUMVENTION','NDA and non-circumvention'],
  ['XTRACASH_AGENCY_SAAS','XTRA-CASH agency and SaaS agreement'],
  ['SERVICE_FEES_SLA','Service fees and SLA'],
  ['DATA_PROCESSING','Data processing and security'],
  ['COLLECTIONS_ADMIN_AUTHORITY','Collections administration authority'],
  ['PROVIDER_MERCHANT_TERMS','FlexiFusions merchant / collector terms'],
  ['PROVIDER_MANDATE_TERMS','FlexiFusions mandate terms'],
  ['WHOLESALE_FACILITY','Wholesale credit facility'],
  ['BACKUP_STEP_IN','Lender continuity / step-in protocol'],
];

export function ProviderAgreements({lenderId}:{lenderId:string}){
  const {client}=useAuth(); const toast=useToast();
  const items=useApi(c=>c.request<Agreement[]>('GET',`/admin/lenders/${lenderId}/agreements`),[lenderId]);
  const providerCases=useApi(c=>c.request<ProviderCase[]>('GET',`/admin/lenders/${lenderId}/provider-cases`),[lenderId]);
  const live=useApi(c=>c.request<LiveAgreement[]>('GET',`/admin/agency-contracts/lenders/${lenderId}`),[lenderId]);
  const reloadLive=live.reload;
  useEffect(()=>{
    const refresh=()=>{ void reloadLive(); void items.reload(); };
    window.addEventListener('xtra-agreement-updated',refresh);
    window.addEventListener('focus',refresh);
    const timer=window.setInterval(()=>{if(document.visibilityState==='visible') refresh();},30000);
    return ()=>{window.clearInterval(timer);window.removeEventListener('xtra-agreement-updated',refresh);window.removeEventListener('focus',refresh);};
  },[reloadLive,items.reload]);
  async function downloadLive(id:string){
    try {
      const blob=await client.blob(`/admin/lenders/${lenderId}/agency-contract/${id}/export/pdf`);
      const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='agency-agreement.pdf';a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);
      void reloadLive();
    } catch { toast('Could not download this agreement.'); }
  }
  const {me}=useAuth();
  const [status,setStatus]=useState('DRAFT');
  const add=useAction(async(form:HTMLFormElement)=>{
    const data=new FormData(form);
    const signedDate=String(data.get('signedDate')||'');
    if(signedDate)data.set('signedAt',new Date(signedDate).toISOString());
    else data.delete('signedAt');
    data.delete('signedDate');
    await client.request('POST',`/admin/lenders/${lenderId}/agreements`,data);
    form.reset(); setStatus('DRAFT'); await items.reload(); toast('Agreement record saved');
  });
  async function openFile(path:string){
    try{const blob=await client.blob(path);const url=URL.createObjectURL(blob);window.open(url,'_blank','noopener,noreferrer');setTimeout(()=>URL.revokeObjectURL(url),60000);}
    catch{toast('Could not open this agreement file.');}
  }
  return <Card className="space-y-4 p-4">
    <div><h2 className="font-extrabold">Agreements & legal records</h2><p className="mt-1 text-xs text-muted">Keep each lender’s signed XTRA-CASH and provider contracts with its onboarding record. Executed agreements need a signed PDF.</p></div>
    <section className="space-y-2">
      <div className="flex items-center justify-between"><h3 className="text-sm font-bold">Live agreements</h3><Button size="sm" variant="secondary" onClick={()=>void reloadLive()}>Refresh</Button></div>
      <p className="text-xs text-muted">Issued agreements and signatures are recorded automatically.</p>
      {live.error&&<Alert tone="amber">{live.error}</Alert>}
      {live.loading&&!live.data?<Loading/>:!live.data?.length?<p className="text-xs text-muted">No agreements issued yet.</p>:live.data.map(a=><div key={a.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-line p-3">
        <FileText size={17} className="text-brand-purple"/>
        <div className="min-w-0 flex-1"><b className="text-sm">Agency agreement · {a.version}</b><p className="text-xs text-muted">{new Date(a.issued_at).toLocaleDateString()} · {a.signatures}/2 signed · {a.downloads} downloads</p></div>
        <StatusBadge status={a.withdrawal_reason?'WITHDRAWN':a.superseded_at?'SUPERSEDED':a.signatures===2?'EXECUTED':a.signatures?'PARTIALLY_SIGNED':'SENT_FOR_SIGNATURE'}/>
        {me?.roles.includes('SUPER_ADMIN')&&<Button size="sm" variant="secondary" onClick={()=>void downloadLive(a.id)}>PDF</Button>}
      </div>)}
    </section>
    {providerCases.data?.map(c=><div key={c.id} className="flex flex-wrap items-center gap-2 rounded-xl bg-surface p-3"><div className="min-w-0 flex-1"><b className="text-sm">{c.provider_name} · {c.platform_name}</b><p className="text-xs text-muted">{c.next_action}{c.provider_reference?` · ${c.provider_reference}`:''}</p></div><Badge tone={c.referral_ready?'green':'amber'}>{c.referral_ready?'Referral ready':'Agreements needed'}</Badge><StatusBadge status={c.status}/><Link className="text-xs font-bold text-brand-purple underline" href="/service-providers">Open partner cases</Link></div>)}
    {providerCases.error&&<Alert tone="amber">Provider case status is unavailable. Open Payment partners to refresh it.</Alert>}
    <Alert tone="blue">This area records and files agreement evidence. It does not create a digital signature or make a draft legally effective. Do not mark an agreement executed without the signed counterpart.</Alert>
    <form className="grid gap-3 rounded-xl border border-line p-3 md:grid-cols-2" onSubmit={e=>{e.preventDefault();add.run(e.currentTarget);}}>
      <Field label="Agreement type"><select name="agreementType" required className="h-10 w-full rounded-xl border border-line bg-white px-3 text-sm">{types.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></Field>
      <Field label="Status"><select name="status" value={status} onChange={e=>setStatus(e.target.value)} className="h-10 w-full rounded-xl border border-line bg-white px-3 text-sm">{['DRAFT','LEGAL_REVIEW','READY_TO_SIGN','SENT_FOR_SIGNATURE','PARTIALLY_SIGNED','EXECUTED','REJECTED','SUPERSEDED'].map(v=><option key={v}>{v}</option>)}</select></Field>
      <Field label="Document title"><Input name="title" required minLength={3} maxLength={200} placeholder="Example: Microlender Agency and SaaS Agreement"/></Field>
      <Field label="Version"><Input name="version" required maxLength={30} defaultValue="v0.1" placeholder="Example: v1.0"/></Field>
      <Field label="Signed by" hint={status==='EXECUTED'?'Required for executed agreements':'Optional until signed'}><Input name="signedBy" maxLength={160} required={status==='EXECUTED'} placeholder="Example: authorised director"/></Field>
      <Field label="Signature date" hint={status==='EXECUTED'?'Required for executed agreements':'Optional until signed'}><Input name="signedDate" type="date" required={status==='EXECUTED'}/></Field>
      <Field label="PDF file" hint={status==='EXECUTED'?'Required for executed agreements':'PDF, up to 4 MB'}><Input name="file" type="file" accept="application/pdf" required={status==='EXECUTED'}/></Field>
      <Field label="Approved Drive link" hint="Use the private, authorised document link if the file is not uploaded here"><Input name="sourceLink" type="url" maxLength={2000} placeholder="https://drive.google.com/..."/></Field>
      <Field label="Record note"><Input name="notes" maxLength={3000} placeholder="Example: Awaiting lender countersignature"/></Field>
      {add.error&&<div className="md:col-span-2"><Alert tone="red">{add.error}</Alert></div>}
      <div className="md:col-span-2"><Button type="submit" loading={add.loading}><Upload size={15} className="mr-2"/>Save agreement record</Button></div>
    </form>
    <div className="divide-y divide-line">
      {items.loading&&!items.data?<Loading/>:items.error?<Alert tone="red">{items.error}</Alert>:!items.data?.length?<p className="py-4 text-sm text-muted">No agreements recorded for this lender.</p>:items.data.map(a=><div key={a.id} className="flex flex-wrap items-center gap-3 py-3">
        <span className="grid size-9 place-items-center rounded-lg bg-violet-50 text-violet-700"><FileText size={17}/></span>
        <div className="min-w-0 flex-1"><p className="text-sm font-bold">{a.title}</p><p className="text-xs text-muted">{a.agreement_type.replaceAll('_',' ')} · {a.version}{a.signed_by?` · signed by ${a.signed_by}`:''}</p>{a.notes&&<p className="mt-1 text-xs text-muted">{a.notes}</p>}</div>
        <StatusBadge status={a.status}/>
        {a.file_url&&<Button size="sm" variant="secondary" onClick={()=>void openFile(a.file_url!)}>View PDF</Button>}
        {a.source_link&&<a className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-line px-3 text-xs font-semibold" href={a.source_link} target="_blank" rel="noreferrer"><ExternalLink size={13}/>Open Drive</a>}
      </div>)}
    </div>
  </Card>;
}
