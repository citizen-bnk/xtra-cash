'use client';
import { useState } from 'react';
import { Alert, Button, Card, Field, Input, Textarea } from './components';
import { useAction, useApi, useClient } from './api';

type ContractView = {
  planned: boolean; enabled: boolean; id?: string; digest?: string; savedMark?: string;
  template?: { version:string; terms:string; legalApprovalRef:string };
  preview?: { version:string; terms:string; lenderName:string; lenderCompany?:string; ncrNumber?:string };
  side?: 'LENDER' | 'PLATFORM'; canSign?: boolean;
  snapshot?: { version:string; terms:string; lenderName:string; lenderCompany:string; ncrNumber:string;
    lenderRepresentative:string; platformRepresentative:string; lenderAuthorityRef:string; platformAuthorityRef:string; legalApprovalRef:string };
  signatures?: {side:'LENDER'|'PLATFORM';signedAt:string}[];
};
export function AgencyContract({ lenderId }: {lenderId?:string}) {
  const client = useClient();
  const url=lenderId ? '/admin/lenders/'+lenderId+'/agency-contract' : '/lender/agency-contract';
  const view=useApi(c=>c.request<ContractView>('GET',url),[url]);
  const [downloadError,setDownloadError]=useState('');
  const d=view.data, s=d?.snapshot;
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
      <div className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-xl border p-4 text-sm" tabIndex={0} aria-label="Exact agreement terms">{s.terms}</div>
      <p className="break-all text-xs text-muted">Agreement ID: {d.id}<br/>SHA-256: {d.digest}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" onClick={()=>save('pdf')}>Download PDF</Button>
        <Button variant="secondary" onClick={()=>save('docx')}>Download Word copy</Button>
        <Button variant="secondary" onClick={()=>view.reload()} loading={view.loading}>Refresh status</Button>
      </div>
      {downloadError && <Alert tone="red">{downloadError}</Alert>}
      {d.canSign && d.id && d.digest && <Sign key={d.id} url={url} id={d.id} digest={d.digest}
        name={d.side==='PLATFORM'?s.platformRepresentative:s.lenderRepresentative} saved={d.savedMark} onChange={view.reload}/>}
    </>}
    {!!lenderId && d.enabled && signed<2 && <Issue key={d.id??'new'} url={url} previous={s} template={d.template} digest={d.digest} onChange={view.reload}/>}
  </Card>;
}

function Sign({url,id,digest,name,saved,onChange}:{url:string;id:string;digest:string;name:string;saved?:string;onChange:()=>unknown}) {
  const client=useClient();
  const [mark,setMark]=useState('');
  const [accept,setAccept]=useState(false);
  const [remember,setRemember]=useState(false);
  const action=useAction(async()=>{
    await client.request('POST',url+'/sign',{contractId:id,digest,mark,accept,remember});
    setAccept(false);setMark('');await onChange();
  });
  return <form className="space-y-3 rounded-xl border p-4" onSubmit={e=>{e.preventDefault();if(accept && mark.trim()===name) action.run();}}>
    <Field label={'Type your full name: '+name}><Input value={mark} onChange={e=>setMark(e.target.value)} required maxLength={100} autoComplete="off"/></Field>
    {saved===name && <Button type="button" variant="secondary" onClick={()=>setMark(saved)}>Use my saved typed name</Button>}
    <label className="flex gap-2 text-sm"><input type="checkbox" checked={accept} onChange={e=>setAccept(e.target.checked)} required/>
      I am authorised to sign for my company, have reviewed this exact agreement, and intend my typed name to be my electronic signature on it.</label>
    <label className="flex gap-2 text-sm"><input type="checkbox" checked={remember} onChange={e=>setRemember(e.target.checked)}/>
      Remember my typed name for later. I will still have to approve each agreement.</label>
    <p className="text-xs text-muted">Sign in again if more than five minutes have passed since you last authenticated.</p>
    {action.error && <Alert tone="red">{action.error}</Alert>}
    <Button type="submit" loading={action.loading} disabled={!accept || mark.trim()!==name}>Sign this version</Button>
  </form>;
}

function Issue({url,digest,previous,template,onChange}:{url:string;digest?:string;previous?:ContractView['snapshot'];template?:ContractView['template'];onChange:()=>unknown}) {
  const client=useClient();
  const [open,setOpen]=useState(false);
  const action=useAction(async(form:HTMLFormElement)=>{
    const data=new FormData(form);
    const f=Object.fromEntries(['version','terms','legalApprovalRef','lenderAuthorityRef','platformAuthorityRef','approved'].map(key=>[key,data.get(key)]));
    await client.request('POST',url+'/issue',{version:f.version,terms:f.terms,legalApprovalRef:f.legalApprovalRef,
      lenderAuthorityRef:f.lenderAuthorityRef,platformAuthorityRef:f.platformAuthorityRef,approved:f.approved==='on',...(digest?{replaceDigest:digest}:{})});
    setOpen(false);await onChange();
  });
  if (!open) return <Button variant="secondary" onClick={()=>setOpen(true)}>{digest?'Prepare replacement version':'Prepare approved agreement'}</Button>;
  return <form className="space-y-3 rounded-xl border p-4" onSubmit={e=>{e.preventDefault();action.run(e.currentTarget);}}>
    <p className="text-sm">Only issue final counsel-approved terms. Issuing notifies the lender. Replacing a version does not carry any old signature forward. You will be named as the XTRA-CASH signatory.</p>
    <Field label="Approved template version"><Input name="version" maxLength={80} defaultValue={previous?.version ?? template?.version} required/></Field>
    <Field label="Counsel-approved complete terms"><Textarea name="terms" rows={10} minLength={150} maxLength={22000} defaultValue={previous?.terms ?? template?.terms} required/></Field>
    <Field label="Legal approval reference (no sensitive data)"><Input name="legalApprovalRef" defaultValue={previous?.legalApprovalRef ?? template?.legalApprovalRef} required maxLength={150}/></Field>
    <Field label="Lender signatory authority reference"><Input name="lenderAuthorityRef" defaultValue={previous?.lenderAuthorityRef} required maxLength={150}/></Field>
    <Field label="XTRA-CASH signatory authority reference"><Input name="platformAuthorityRef" defaultValue={previous?.platformAuthorityRef} required maxLength={150}/></Field>
    <label className="flex gap-2 text-sm"><input type="checkbox" name="approved" required/>Counsel approved these terms and both signatories’ authority has been checked.</label>
    {action.error && <Alert tone="red">{action.error}</Alert>}
    <Button type="submit" loading={action.loading}>Issue for lender signature</Button>
    <Button type="button" variant="secondary" onClick={()=>setOpen(false)}>Cancel</Button>
  </form>;
}
