'use client';
import { useEffect, useMemo, useState } from 'react';
import { Alert, Badge, Button, Card, Field, Input, Loading, Modal, useAction, useApi, useAuth, useToast } from '@xtra/ui';
import { ArrowUpRight, FileText, Link2, RefreshCw } from 'lucide-react';
import { ProviderAgreements } from '../lenders/[id]/ProviderAgreements';
import { DOCUMENT_LABELS, type DocumentType } from '@xtra/shared';

type AccreditationDoc = { id:string; type:DocumentType; fileName:string; status:'UPLOADED'|'ACCEPTED'|'REJECTED'; analysisStatus?:string; analysisNote?:string|null; url:string };
type LenderRecord = { documents?:AccreditationDoc[] };
type Agreement = { id:string; agreement_type:string; title:string; version:string; status:string; original_name:string|null; file_url:string|null };
type LegalAcceptance={id:string;lender_id:string;lender_name:string;title:string;agreement_type:string;version:string;signature_name:string;accepted_at:string;digest:string};
type LinkedDoc = { id:string; case_id:string; source_kind:'ACCREDITATION'|'AGREEMENT'|'LEGAL_ACCEPTANCE'; accreditation_document_id:string|null; lender_agreement_id:string|null; legal_acceptance_id:string|null; required_by_provider:boolean; status:string; provider_reference:string|null; note:string; submitted_at:string|null; updated_at:string; document_type:string; file_name:string; accreditation_status:string; analysis_status:string|null; analysis_note:string|null };

export function ProviderCaseDocuments({caseId,lenderId,lenderName,secureIntakeUrl}:{caseId:string;lenderId:string;lenderName:string;secureIntakeUrl:string|null}) {
  const {client}=useAuth(); const toast=useToast();
  const lender=useApi(c=>c.admin.lender(lenderId),[lenderId]);
  const agreements=useApi(c=>c.request<Agreement[]>('GET',`/admin/lenders/${lenderId}/agreements`),[lenderId]);
  const signedAgreements=useApi(c=>c.request<LegalAcceptance[]>('GET',`/admin/legal-agreements/acceptances?lenderId=${encodeURIComponent(lenderId)}`),[lenderId]);
  const mail=useApi(c=>c.request<{sender:string|null;recipient:string|null;enabled:boolean;copy:string|null;contact_name:string;provider_name:string;lender_name:string}>('GET',`/admin/provider-onboarding/cases/${caseId}/email-settings`),[caseId]);
  useEffect(()=>{if(mail.data?.recipient)setRecipient(mail.data.recipient);},[mail.data?.recipient]);
  const cover=useAction(async()=>{
    const blob=await client.blob('/partner-compliance/'+lenderId+'/cover/pdf');
    const url=URL.createObjectURL(blob),a=document.createElement('a');
    a.href=url;a.download=lenderName.replace(/[^a-zA-Z0-9-]/g,'-')+'-provider-cover.pdf';a.click();
    setTimeout(()=>URL.revokeObjectURL(url),10000);
  });
  const upload=useAction(async(form:HTMLFormElement)=>{
    await client.request('POST',`/lender-onboarding/organisations/${lenderId}/documents`,new FormData(form));
    form.reset();await lender.reload();toast('Supporting document uploaded. Review it on the lender profile, then link it to this pack.');
  });
  const linked=useApi(c=>c.request<LinkedDoc[]>('GET',`/admin/provider-onboarding/cases/${caseId}/documents`),[caseId]);
  const [selected,setSelected]=useState(''); const [required,setRequired]=useState(true); const [references,setReferences]=useState<Record<string,string>>({});
  const [packageOpen,setPackageOpen]=useState(false); const [recipient,setRecipient]=useState(''); const [packageIds,setPackageIds]=useState<string[]>([]);
  const allFiles=[
    ...(lender.data?.documents?.map(d=>({id:'ACCREDITATION:'+d.id,name:(DOCUMENT_LABELS[d.type]||d.type)+' · '+d.fileName,status:d.status}))??[]),
    ...(agreements.data?.filter(a=>a.status==='EXECUTED').map(a=>({id:'AGREEMENT:'+a.id,name:a.title+' · '+a.original_name,status:'Signed'}))??[])
  ];
  const linkedIds=new Set((linked.data??[]).map(d=>d.source_kind==='AGREEMENT'?`AGREEMENT:${d.lender_agreement_id}`:d.source_kind==='LEGAL_ACCEPTANCE'?`LEGAL_ACCEPTANCE:${d.legal_acceptance_id}`:`ACCREDITATION:${d.accreditation_document_id}`));
  const available=useMemo(()=>[
    ...(lender.data?.documents?.filter(d=>!linkedIds.has(`ACCREDITATION:${d.id}`)).map(d=>({value:`ACCREDITATION:${d.id}`,label:`${DOCUMENT_LABELS[d.type]} · ${d.fileName} · ${d.status}`}))??[]),
    ...(agreements.data?.filter(a=>a.status==='EXECUTED'&&!linkedIds.has(`AGREEMENT:${a.id}`)).map(a=>({value:`AGREEMENT:${a.id}`,label:`Agreement · ${a.title} v${a.version} · EXECUTED`}))??[]),
    ...(signedAgreements.data?.filter(a=>!linkedIds.has(`LEGAL_ACCEPTANCE:${a.id}`)).map(a=>({value:`LEGAL_ACCEPTANCE:${a.id}`,label:`Signed platform agreement · ${a.title} v${a.version}`}))??[])
  ],[lender.data?.documents,agreements.data,signedAgreements.data,linked.data]);
  const attach=useAction(async()=>{
    if(!selected)throw new Error('Choose a lender profile document first.');
    const [sourceKind,documentId]=selected.split(':');
    await client.request('POST',`/admin/provider-onboarding/cases/${caseId}/documents`,{sourceKind,documentId,requiredByProvider:required});
    setSelected(''); await linked.reload(); toast('Profile document linked to this provider case. The file remains in the lender vault.');
  });
  const update=useAction(async(doc:LinkedDoc,status:string,note='')=>{
    await client.request('PUT',`/admin/provider-onboarding/cases/${caseId}/documents/${doc.id}`,{status,note,providerReference:references[doc.id]||undefined});
    await linked.reload(); toast(status==='READY'?'Document prepared for provider submission':status==='SUBMITTED_TO_PROVIDER'?'Provider submission reference recorded':status==='ACCEPTED_BY_PROVIDER'?'Provider acceptance recorded':status==='REJECTED_BY_PROVIDER'?'Provider correction request recorded':'Document marked not required');
  });
  const sendPackage=useAction(async()=>{
    const result=await client.request<{status:string;recipient:string;deliveryReference:string;files:string[]}>('POST',`/admin/provider-onboarding/cases/${caseId}/share-documents`,{documents:packageIds.map(value=>{const [sourceKind,documentId]=value.split(':');return {sourceKind,documentId};})});
    setPackageOpen(false); setPackageIds([]); await linked.reload(); toast(`Sent ${result.files.length} reviewed file(s) to ${result.recipient} · ${result.deliveryReference}`);
  });
  const preview=useAction(async(doc:LinkedDoc)=>{
    const filePath=doc.source_kind==='AGREEMENT'?`/admin/lenders/${lenderId}/agreements/${doc.lender_agreement_id}/file`:doc.source_kind==='LEGAL_ACCEPTANCE'?`/admin/legal-agreements/acceptances/${doc.legal_acceptance_id}/pdf`:`/admin/lenders/${lenderId}/documents/${doc.accreditation_document_id}/file`;
    const blob=await client.blob(filePath);
    const url=URL.createObjectURL(blob); window.open(url,'_blank','noopener,noreferrer'); setTimeout(()=>URL.revokeObjectURL(url),60_000);
  });
  const markSubmitted=(doc:LinkedDoc)=>{
    const reference=references[doc.id]?.trim();
    if(!secureIntakeUrl) { toast('Add the provider’s secure application link to this case before recording a submission.'); return; }
    if(!reference) { toast('Enter the receipt or reference issued by FlexiFusions.'); return; }
    void update.run(doc,'SUBMITTED_TO_PROVIDER');
  };
  if(lender.loading&&!lender.data||linked.loading&&!linked.data)return <Card className="p-4"><Loading/></Card>;
  if(lender.error||linked.error)return <Alert tone="red">Could not load the lender vault or provider case documents. {lender.error||linked.error}</Alert>;
  return <Card className="space-y-3 p-4">
    <div className="flex items-start gap-2"><FileText size={18} className="mt-0.5 text-violet-700"/><div className="min-w-0 flex-1"><h3 className="font-extrabold">{lenderName} · submission documents</h3><p className="text-xs text-muted">Choose uploaded documents and signed contracts to share with the partner.</p></div><Button size="sm" variant="secondary" onClick={()=>{setPackageIds([]);setRecipient(mail.data?.recipient??'');setPackageOpen(true);}}>Share documents</Button><Button size="sm" variant="secondary" onClick={()=>{void Promise.all([lender.reload(),agreements.reload(),signedAgreements.reload(),linked.reload()]);}}><RefreshCw size={14}/></Button></div>
    <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto] sm:items-end">
      <Field label="Lender vault document"><select className="h-10 w-full rounded-xl border border-line bg-white px-3 text-sm" value={selected} onChange={e=>setSelected(e.target.value)}><option value="">Choose a document…</option>{available.map(d=><option key={d.value} value={d.value}>{d.label}</option>)}</select></Field>
      <label className="flex h-10 items-center gap-2 text-xs"><input type="checkbox" checked={required} onChange={e=>setRequired(e.target.checked)}/>Required by provider</label>
      <Button size="sm" disabled={!selected||attach.loading} loading={attach.loading} onClick={()=>attach.run()}><Link2 size={14} className="mr-1"/>Link file</Button>
    </div>
    <details className="rounded-xl border border-line p-3">
      <summary className="cursor-pointer text-sm font-semibold">Prepare or upload documents</summary>
      <div className="mt-3 space-y-4">
       <a href={`/lenders/${lenderId}`} className="text-sm font-semibold text-brand-purple underline">Open lender profile and accreditation review</a>
       <Button size="sm" variant="secondary" loading={cover.loading} onClick={()=>void cover.run()}>Prepare cover sheet</Button>
       {cover.error&&<Alert tone="red">{cover.error}</Alert>}
       <form className="space-y-3" onSubmit={e=>{e.preventDefault();void upload.run(e.currentTarget);}}>
        <Field label="Supporting document"><select name="type" className="w-full rounded-xl border border-line p-2">
         <option value="PROVIDER_INTAKE">Provider application / intake</option>
         <option value="FUNDS_FLOW_REVIEW">Funds flow / supporting report</option>
        </select></Field>
        <Field label="File"><Input name="file" type="file" accept="application/pdf,image/png,image/jpeg" required/></Field>
        {upload.error&&<Alert tone="red">{upload.error}</Alert>}
        <Button size="sm" type="submit" loading={upload.loading}>Upload for lender</Button>
       </form>
       <ProviderAgreements lenderId={lenderId}/>
      </div>
    </details>
    {attach.error&&<Alert tone="red">{attach.error}</Alert>}
    {!available.length&&<p className="text-xs text-muted">All eligible lender files are linked, or no lender documents have been uploaded yet. Only executed agreements can be attached.</p>}
    {linked.data?.length? <div className="divide-y divide-line rounded-xl border border-line">{linked.data.map(doc=><div key={doc.id} className="space-y-2 p-3">
      <div className="flex flex-wrap items-center gap-2"><div className="min-w-0 flex-1"><div className="truncate text-sm font-bold">{doc.source_kind==='AGREEMENT'?'Executed agreement':doc.source_kind==='LEGAL_ACCEPTANCE'?'Signed platform agreement':DOCUMENT_LABELS[doc.document_type as DocumentType]||doc.document_type} · {doc.file_name}</div><p className="text-xs text-muted">Lender record: {doc.accreditation_status}{doc.required_by_provider?' · Required':''}{doc.analysis_status?` · Analysis ${doc.analysis_status.toLowerCase()}`:''}</p></div><Badge tone={doc.status==='ACCEPTED_BY_PROVIDER'?'green':doc.status==='REJECTED_BY_PROVIDER'?'red':doc.status==='SUBMITTED_TO_PROVIDER'?'blue':'amber'}>{doc.status.replaceAll('_',' ')}</Badge><Button size="sm" variant="secondary" disabled={preview.loading} onClick={()=>preview.run(doc)}><FileText size={13} className="mr-1"/>View</Button></div>
      {doc.analysis_note&&<p className="rounded-lg bg-surface p-2 text-xs text-muted">{doc.analysis_note}</p>}
      {doc.note&&<p className="text-xs text-muted">Case note: {doc.note}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {doc.status==='LINKED'&&<Button size="sm" disabled={update.loading||doc.accreditation_status!==(doc.source_kind==='ACCREDITATION'?'ACCEPTED':'EXECUTED')} loading={update.loading} onClick={()=>update.run(doc,'READY')}>Mark ready</Button>}
        {doc.status==='LINKED'&&doc.accreditation_status!==(doc.source_kind==='ACCREDITATION'?'ACCEPTED':'EXECUTED')&&<span className="text-xs text-muted">{doc.source_kind==='ACCREDITATION'?'Accept it in lender accreditation review before preparing it.':'Only executed lender agreements can be prepared.'}</span>}
        {doc.status==='READY'&&<><input className="h-9 min-w-48 flex-1 rounded-lg border border-line px-3 text-sm" placeholder="Provider receipt/reference" value={references[doc.id]??''} onChange={e=>setReferences(v=>({...v,[doc.id]:e.target.value}))}/><Button size="sm" variant="secondary" onClick={()=>window.open(secureIntakeUrl||undefined,'_blank','noopener,noreferrer')} disabled={!secureIntakeUrl}><ArrowUpRight size={13} className="mr-1"/>Open provider portal</Button><Button size="sm" disabled={!secureIntakeUrl||!references[doc.id]?.trim()||update.loading} loading={update.loading} onClick={()=>markSubmitted(doc)}>Record submitted</Button></>}
        {doc.status==='SUBMITTED_TO_PROVIDER'&&<><Button size="sm" onClick={()=>update.run(doc,'ACCEPTED_BY_PROVIDER')}>Record provider accepted</Button><Button size="sm" variant="secondary" onClick={()=>{const note=window.prompt('Enter the provider correction request:');if(note?.trim())void update.run(doc,'REJECTED_BY_PROVIDER',note.trim());}}>Record correction</Button></>}
        {doc.status==='LINKED'&&<Button size="sm" variant="secondary" onClick={()=>{const note=window.prompt('Why is this file not required by the provider?');if(note?.trim())void update.run(doc,'NOT_REQUIRED',note.trim());}}>Not required</Button>}
        {doc.provider_reference&&<span className="text-xs text-muted">Receipt {doc.provider_reference}{doc.submitted_at?` · ${new Date(doc.submitted_at).toLocaleDateString('en-ZA')}`:''}</span>}
      </div>
    </div>)}</div>:<p className="rounded-xl bg-surface p-3 text-sm text-muted">No files linked yet. Link the reviewed CIPC, NCR, tax, bank or director documents from Precious Affinity’s accreditation vault.</p>}
    {update.error&&<Alert tone="red">{update.error}</Alert>}
    <Alert tone="blue">An authorised admin can either upload these files in the secure provider portal and record its receipt, or email a selected package to an authorised recipient. Every email share is recorded in the case audit trail.</Alert>
    <Modal open={packageOpen} title="Share lender documents" onClose={()=>{if(!sendPackage.loading)setPackageOpen(false);}}>
      <div className="space-y-3"><p className="text-sm font-semibold">{lenderName} → {mail.data?.provider_name??'Partner'}</p><p className="break-all text-sm"><b>From</b> {mail.data?.contact_name} · {mail.data?.sender??'Partner inbox not configured'}</p>
       <Field label="Provider contact"><Input type="email" value={recipient} readOnly required/></Field>
       {mail.data?.copy&&<p className="break-all text-xs text-muted">Copy · {mail.data.copy}</p>}
       {!mail.data?.enabled&&<Alert tone="amber">Enable the lender’s partner inbox before sending.</Alert>}
       {mail.error&&<Alert tone="red">{mail.error}</Alert>}<div className="space-y-1 rounded-xl border border-line p-2">{allFiles.map(doc=><label key={doc.id} className="flex items-start gap-3 rounded-lg px-2 py-3 text-sm"><input type="checkbox" className="mt-1 h-5 w-5 shrink-0" checked={packageIds.includes(doc.id)} onChange={e=>setPackageIds(ids=>e.target.checked?[...ids,doc.id]:ids.filter(id=>id!==doc.id))}/><span className="min-w-0 break-words">{doc.name}<span className="block text-xs text-muted">{doc.status}</span></span></label>)}
       {!allFiles.length&&<p className="p-3 text-sm text-muted">Upload a lender document or sign an agreement first.</p>}</div>{sendPackage.error&&<Alert tone="red">{sendPackage.error}</Alert>}<div className="flex justify-end gap-2"><Button variant="secondary" disabled={sendPackage.loading} onClick={()=>setPackageOpen(false)}>Cancel</Button><Button disabled={!recipient||!mail.data?.enabled||!packageIds.length} loading={sendPackage.loading} onClick={()=>sendPackage.run()}>Send {packageIds.length} file(s)</Button></div></div>
    </Modal>
  </Card>;
}
