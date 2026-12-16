'use client';
import { useState } from 'react';
import { Alert, Button, Card, Field, Input, Textarea } from './components';
import { useAction, useApi, useClient } from './api';
import { SignatureInput } from './signature-input';

type ContractView = {
  planned: boolean; enabled: boolean; id?: string; digest?: string;
  template?: { version:string; terms:string; legalApprovalRef:string };
  sourceCandidate?: {version:string;sha256:string;url:string};
  preview?: { version:string; terms:string; lenderName:string; lenderCompany?:string; ncrNumber?:string };
  side?: 'LENDER' | 'PLATFORM'; canSign?: boolean;
  snapshot?: { version:string; terms:string; lenderName:string; lenderCompany:string; ncrNumber:string;
    lenderRepresentative:string; platformRepresentative:string; lenderAuthorityRef:string; platformAuthorityRef:string; legalApprovalRef:string; sourceSha256?:string };
  signatures?: {side:'LENDER'|'PLATFORM';signedAt:string}[];
};
export function AgencyContract({ lenderId }: {lenderId?:string}) {
  const client = useClient();
  const url=lenderId ? '/admin/lenders/'+lenderId+'/agency-contract' : '/lender/agency-contract';
  const view=useApi(c=>c.request<ContractView>('GET',url),[url]);
  const [downloadError,setDownloadError]=useState('');
  const d=view.data, s=d?.snapshot;
  const request=useAction(async(id:string)=>{
    await client.request('POST','/admin/agency-contracts/'+id+'/request-signature',{});
    await view.reload();
    return true;
  });
  const [requested,setRequested]=useState(false);
  async function save(format:'pdf'|'docx') {
    setDownloadError('');
    try {
      const blob=await client.blob(url+'/'+d?.id+'/export/'+format);
      const link=document.createElement('a');
      const object=URL.createObjectURL(blob);
      link.href=object;link.download='xtra-cash-agency-agreement.'+format;
      link.click();setTimeout(()=>URL.revokeObjectURL(object),10_000);
    } catch(e) { setDownloadError(e instanceof Error ? e.message : 'The agreement could not be downloaded.'); }
  }
  if (!d?.planned) return view.error ? <Alert tone="red">{view.error}<Button variant="secondary" onClick={()=>view.reload()}>Retry contract status</Button></Alert> : null;
  const signed=d.signatures?.length??0;
  return <Card className="space-y-4" id="agency-agreement">
    <h2 className="font-bold">Lender agency agreement</h2>
    <Alert tone="amber">This lender uses a separate payment provider. Signing does not open a wallet or activate lending, payouts or collections.</Alert>
    {!s && <p className="text-sm">Waiting for your XTRA-CASH signatory to verify authority and issue the approved agreement.</p>}
    {!s && d.preview && <details className="rounded-xl border p-3">
      <summary className="cursor-pointer font-semibold">Preview your agreement draft</summary>
      <p className="my-2 text-sm">{d.preview.lenderName} · {d.preview.lenderCompany} · {d.preview.ncrNumber} · template {d.preview.version}</p>
      <p className="my-2 text-sm text-muted">Generated from your profile. This preview is not issued for signature.</p>
      <div className="max-h-72 overflow-auto whitespace-pre-wrap break-words text-sm" tabIndex={0}>{d.preview.terms}</div>
    </details>}
    {s && <>
      <p className="text-sm"><strong>{s.lenderName}</strong> · {s.lenderCompany} · {s.ncrNumber}</p>
      <p className="text-sm">Version {s.version} · {signed === 2 ? 'Both parties signed' : signed === 1 ? 'Waiting for XTRA-CASH to sign' : 'Waiting for lender to sign'}</p>
      <dl className="text-sm leading-relaxed">
        <dt className="font-semibold">Lender signatory</dt><dd>{s.lenderRepresentative} · {s.lenderAuthorityRef}</dd>
        <dt className="mt-2 font-semibold">XTRA-CASH signatory</dt><dd>{s.platformRepresentative} · {s.platformAuthorityRef}</dd>
        <dt className="mt-2 font-semibold">Legal approval</dt><dd>{s.legalApprovalRef}</dd>
      </dl>
      {s.sourceSha256 ? <p className="break-all text-xs text-muted">Original PDF SHA-256: {s.sourceSha256}. Download the PDF to review the original pages before signing.</p> :
      <div className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-xl border p-4 text-sm" tabIndex={0} aria-label="Exact agreement terms">{s.terms}</div>}
      <p className="break-all text-xs text-muted">Agreement ID: {d.id}<br/>SHA-256: {d.digest}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" onClick={()=>save('pdf')}>Download PDF</Button>
        {!s.sourceSha256 && <Button variant="secondary" onClick={()=>save('docx')}>Download Word copy</Button>}
        <Button variant="secondary" onClick={()=>view.reload()} loading={view.loading}>Refresh status</Button>
        {!!lenderId && d.enabled && signed<2 && d.id && <Button loading={request.loading} onClick={async()=>{
          if(await request.run(d.id!)) setRequested(true);
        }}>Request {signed===0?'lender signature':'countersignature'}</Button>}
      </div>
      {requested && <Alert tone="green">Signing request processed. Check the agreement activity for delivery status.</Alert>}
      {request.error && <Alert tone="red">{request.error}</Alert>}
      {downloadError && <Alert tone="red">{downloadError}</Alert>}
      {d.canSign && d.id && d.digest && <Sign key={d.id} url={url} id={d.id} digest={d.digest}
        name={d.side==='PLATFORM'?s.platformRepresentative:s.lenderRepresentative} onChange={view.reload}/>}
    </>}
    {!!lenderId && d.enabled && signed<2 && <Issue key={d.id??'new'} url={url} previous={s} template={d.template} digest={d.digest} onChange={view.reload}/>}
  </Card>;
}

function Sign({url,id,digest,name,onChange}:{url:string;id:string;digest:string;name:string;onChange:()=>unknown}) {
  const client=useClient();
  const [accept,setAccept]=useState(false);
  const [signature,setSignature]=useState('');
  const [saveProfile,setSaveProfile]=useState(false);
  const [mode,setMode]=useState<'now'|'request'>('now');
  const [authorized,setAuthorized]=useState(false);
  const action=useAction(async()=>{
    await client.request('POST',url+(mode==='request'?'/preauthorize':'/sign'),{contractId:id,digest,accept,signature,saveProfile});
    setAccept(false);setAuthorized(mode==='request');await onChange();
  });
  return <form className="space-y-3 rounded-xl border p-4" onSubmit={e=>{e.preventDefault();if(accept) action.run();}}>
    <p className="text-sm">Signing as <strong>{name}</strong>. The signature record is attached to this exact agreement version and your authenticated account.</p>
    {authorized&&<Alert tone="green">Signing authorised for this agreement for 24 hours. You can revoke it in your signature settings.</Alert>}
    <SignatureInput onChange={setSignature}/>
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={mode==='request'} onChange={e=>setMode(e.target.checked?'request':'now')}/>Apply this signature when requested (within 24 hours)</label>
    <label className="flex gap-2 text-sm"><input type="checkbox" checked={saveProfile} onChange={e=>setSaveProfile(e.target.checked)}/> Save this signature to my profile</label>
    <label className="flex gap-2 text-sm"><input type="checkbox" checked={accept} onChange={e=>setAccept(e.target.checked)} required/>
      I am authorised to sign for my company, have reviewed this exact agreement, and consent to applying this signature to this version.</label>
    <p className="text-xs text-muted">Sign in again if more than five minutes have passed since you last authenticated.</p>
    {action.error && <Alert tone="red">{action.error}</Alert>}
    <Button type="submit" loading={action.loading} disabled={!accept || !signature}>{mode==='request'?'Authorise signing':'Agree & sign'}</Button>
  </form>;
}

function Issue({url,digest,previous,template,onChange}:{url:string;digest?:string;previous?:ContractView['snapshot'];template?:ContractView['template'];onChange:()=>unknown}) {
  const client=useClient();
  const [open,setOpen]=useState(false);
  const choices=useApi(c=>c.request<{lender:{id:string;name:string;email:string|null}|null;platform:{id:string;name:string;email:string|null}[];defaultPlatformId:string;documentTitle:string;sourceCandidate?:ContractView['sourceCandidate']}>('GET',url+'/signatories'),[url]);
  const [platformId,setPlatformId]=useState('');
  const [source,setSource]=useState('');
  const [sourceError,setSourceError]=useState('');
  const candidate=choices.data?.sourceCandidate;
  async function selectSource(file?:File) {
    setSource('');setSourceError('');
    if(!file)return;
    if(file.size>2_000_000){setSourceError('Choose a PDF under 2 MB.');return;}
    const bytes=new Uint8Array(await file.arrayBuffer());
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(b=>b.toString(16).padStart(2,'0')).join('');
    if(candidate&&hash!==candidate.sha256){setSourceError('This PDF does not match the approved reference fingerprint.');return;}
    const reader=new FileReader();
    reader.onload=()=>setSource(String(reader.result).split(',')[1]||'');
    reader.onerror=()=>setSourceError('The file could not be read.');
    reader.readAsDataURL(file);
  }
  const action=useAction(async(form:HTMLFormElement)=>{
    const data=new FormData(form);
    const f=Object.fromEntries(['version','terms','legalApprovalRef','lenderAuthorityRef','platformAuthorityRef','approved'].map(key=>[key,data.get(key)]));
    await client.request('POST',url+'/issue',{version:f.version,terms:f.terms,legalApprovalRef:f.legalApprovalRef,
      lenderAuthorityRef:f.lenderAuthorityRef,platformAuthorityRef:f.platformAuthorityRef,approved:f.approved==='on',platformUserId:platformId||choices.data?.defaultPlatformId,
      ...(source?{sourcePdfBase64:source}:{}),...(digest?{replaceDigest:digest}:{})});
    setOpen(false);await onChange();
  });
  if (!open) return <Button variant="secondary" onClick={()=>setOpen(true)}>{digest?'Prepare replacement version':'Prepare approved agreement'}</Button>;
  return <form className="space-y-3 rounded-xl border p-4" onSubmit={e=>{e.preventDefault();action.run(e.currentTarget);}}>
    <p className="text-sm">Select the signatory and confirm the approved details before issuing.</p>
    {choices.error&&<Alert tone="red">{choices.error}</Alert>}
    <Field label="Document title"><Input readOnly value={choices.data?.documentTitle??'Loading title…'}/></Field>
    <Field label="Lender signatory"><Input readOnly value={choices.data?.lender?.name??'No active lender representative'}/></Field>
    <Field label="XTRA-CASH signatory"><select className="h-10 w-full rounded-xl border border-line bg-white px-3 text-sm" value={platformId||choices.data?.defaultPlatformId||''} onChange={e=>setPlatformId(e.target.value)} required>
      <option value="" disabled>Select a signatory</option>
      {choices.data?.platform.map(p=><option key={p.id} value={p.id}>{p.name}{p.email?' · '+p.email:''}</option>)}
    </select></Field>
    <Field label="Approved template version"><Input name="version" maxLength={80} defaultValue={previous?.version ?? candidate?.version ?? template?.version} required/></Field>
    {candidate && <div className="space-y-2 rounded-xl border p-3 text-sm">
      <p>Original execution copy · {candidate.version}</p>
      <a className="font-semibold underline" href={candidate.url} target="_blank" rel="noreferrer">Open reference PDF in Drive</a>
      <p className="break-all text-xs text-muted">SHA-256 {candidate.sha256}</p>
      <Field label="Upload the exact reference PDF"><Input type="file" accept="application/pdf" onChange={e=>void selectSource(e.target.files?.[0])} required/></Field>
      {sourceError&&<Alert tone="red">{sourceError}</Alert>}
    </div>}
    {candidate ? <input type="hidden" name="terms" value="The complete agreement and schedules are contained in the attached original PDF identified by its SHA-256 fingerprint. Both named representatives must review the original before signing."/> :
      <Field label="Counsel-approved complete terms"><Textarea name="terms" rows={10} minLength={150} maxLength={22000} defaultValue={previous?.terms ?? template?.terms} required/></Field>}
    <Field label="Legal approval reference (no sensitive data)"><Input name="legalApprovalRef" defaultValue={previous?.legalApprovalRef ?? template?.legalApprovalRef} required maxLength={150}/></Field>
    <Field label="Lender signatory authority reference"><Input name="lenderAuthorityRef" defaultValue={previous?.lenderAuthorityRef} required maxLength={150}/></Field>
    <Field label="XTRA-CASH signatory authority reference"><Input name="platformAuthorityRef" defaultValue={previous?.platformAuthorityRef} required maxLength={150}/></Field>
    <label className="flex gap-2 text-sm"><input type="checkbox" name="approved" required/>Counsel approved these terms and both signatories’ authority has been checked.</label>
    {action.error && <Alert tone="red">{action.error}</Alert>}
    <Button type="submit" loading={action.loading} disabled={!!(candidate&&!source)||!choices.data?.lender||!choices.data.platform.some(p=>p.id===(platformId||choices.data?.defaultPlatformId))}>Issue for lender signature</Button>
    <Button type="button" variant="secondary" onClick={()=>setOpen(false)}>Cancel</Button>
  </form>;
}
