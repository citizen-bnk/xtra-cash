'use client';
import { useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, Landmark, Mail, Plus, RefreshCw } from 'lucide-react';
import { Alert, Badge, Button, Card, Field, Input, Loading, Modal, PageHeader, StatusBadge, useAction, useApi, useAuth, useToast } from '@xtra/ui';
import { PaymentPartnerMail } from '../lenders/[id]/PaymentPartnerMail';
import { ProviderCaseDocuments } from './ProviderCaseDocuments';

type Platform={id:string;platform_key:string;name:string;service_type:string;status:string;source_note:string;evidence_url:string|null;confirmed_at:string|null};
type Provider={id:string;legal_name:string;display_name:string;registration_number:string|null;regulatory_register:string|null;regulatory_status:string;sponsoring_bank:string|null;contact_name:string|null;contact_email:string|null;contact_phone:string|null;verification_source_url:string|null;verification_checked_at:string|null;commercial_status:string;commercial_evidence_url:string|null;notes:string;platforms:Platform[];open_cases:number};
type Case={id:string;lender_id:string;lender_name:string;lender_registration_number:string|null;lender_ncr_number:string|null;lender_email:string|null;lender_phone:string|null;provider_name:string;platform_name:string;platform_key:string;platform_status:string;status:string;provider_reference:string|null;secure_intake_url:string|null;next_action:string;notes:string;referral_ready:boolean;communications:{id:string;recipient:string;subject:string;status:string;error_code:string|null;attachments:{fileName:string;caseDocumentId:string}[]|null;sent_at:string|null;created_at:string}[]};
type Lender={id:string;name:string;registrationNumber?:string|null;contactEmail?:string|null};
const caseStatuses=['DRAFT','AWAITING_LENDER','SUBMITTED_TO_PROVIDER','UNDER_REVIEW','PROVIDER_APPROVED','SANDBOX','PRODUCTION_REVIEW','PRODUCTION_APPROVED','DECLINED','PAUSED','CLOSED'];
const platformStatuses=['PROPOSAL_ONLY','CONFIRMATION_REQUIRED','CONFIRMED','SANDBOX_READY','PRODUCTION_APPROVED','SUSPENDED'];

export default function ServiceProvidersPage(){
  const {client}=useAuth(); const toast=useToast();
  const providers=useApi(c=>c.request<Provider[]>('GET','/admin/service-providers'),[]);
  const cases=useApi(c=>c.request<Case[]>('GET','/admin/provider-onboarding/cases'),[]);
  const lenders=useApi(c=>c.admin.lenders(),[]);
  const [introCase,setIntroCase]=useState<Case|null>(null);
  const [lenderId,setLenderId]=useState(''); const [platformId,setPlatformId]=useState('');
  const [profileEdit,setProfileEdit]=useState<Provider|null>(null); const [platformEdit,setPlatformEdit]=useState<Platform|null>(null); const [caseEdit,setCaseEdit]=useState<Case|null>(null); const [sendCase,setSendCase]=useState<Case|null>(null);
  const create=useAction(async()=>{
    if(!lenderId||!platformId)throw new Error('Choose a microlender and a platform first.');
    await client.request('POST',`/admin/lenders/${lenderId}/provider-cases`,{platformId});
    toast('Provider case created. Complete the lender agreements before sending the referral.');
    await Promise.all([cases.reload(),providers.reload()]);
  });
  const updatePlatform=useAction(async(form:HTMLFormElement)=>{
    const values=Object.fromEntries(new FormData(form).entries());
    await client.request('PUT',`/admin/provider-platforms/${platformEdit?.id}`,values);
    setPlatformEdit(null); await providers.reload(); toast('Provider platform status updated with its evidence record.');
  });
  const updateProfile=useAction(async(form:HTMLFormElement)=>{
    const values=Object.fromEntries(Array.from(new FormData(form).entries()).filter(([,v])=>String(v).trim()));
    await client.request('PUT',`/admin/service-providers/${profileEdit?.id}`,{...values,commercialEvidenceUrl:values.commercialEvidenceUrl||undefined,contactPhone:values.contactPhone||undefined,notes:values.notes??''});
    setProfileEdit(null); await providers.reload(); toast('Payment provider profile updated.');
  });
  const updateCase=useAction(async(form:HTMLFormElement)=>{
    const values=Object.fromEntries(Array.from(new FormData(form).entries()).filter(([,v])=>String(v).trim()));
    await client.request('PUT',`/admin/provider-onboarding/cases/${caseEdit?.id}`,{...values,notes:values.notes??''});
    setCaseEdit(null); await cases.reload(); toast('Microlender provider case updated.');
  });
  const sendReferral=useAction(async(id:string)=>{
    const result=await client.request<{status:string;recipient:string}>('POST',`/admin/provider-onboarding/cases/${id}/referral-email`,{});
    setSendCase(null); await cases.reload(); toast(`Referral email sent to ${result.recipient}`);
  });
  const sendIntro=useAction(async(id:string)=>{
    const result=await client.request<{recipient:string}>('POST',`/admin/provider-onboarding/cases/${id}/intro-email`,{});
    setIntroCase(null); await cases.reload(); toast(`Enquiry accepted for delivery to ${result.recipient}`);
  });

  if(!providers.data)return providers.error?<Alert tone="red">{providers.error}</Alert>:<Loading/>;
  const ff=providers.data.find(p=>p.id==='flexifusions-sa');
  const lenderList=(lenders.data??[]) as Lender[];
  return <div className="space-y-5">
    <PageHeader title="Payment partners" subtitle="Manage provider records and lender-by-lender onboarding." actions={<Button variant="secondary" onClick={()=>{void Promise.all([providers.reload(),cases.reload(),lenders.reload()]);}}><RefreshCw size={15} className="mr-2"/>Refresh</Button>}/>
    <Alert tone="amber" title="No pooled repayment account">Microlenders remain the credit providers. Payments should settle directly to each lender through its own approved provider account. XTRA-CASH’s payment rails stay off until provider, lender and legal gates are recorded.</Alert>
    {!ff?<Alert tone="red">FlexiFusions provider record is missing.</Alert>:<Card className="space-y-4 p-4">
      <div className="flex flex-wrap items-start gap-3">
        <span className="grid size-11 place-items-center rounded-xl bg-violet-100 text-violet-800"><Landmark size={21}/></span>
        <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h2 className="text-lg font-extrabold">{ff.display_name}</h2><Badge tone="amber">Provider details · {ff.regulatory_status.replaceAll('_',' ')}</Badge><Badge tone={ff.commercial_status==='CONTRACTED'?'green':'amber'}>XTRA-CASH relationship · {ff.commercial_status.replaceAll('_',' ')}</Badge></div><p className="mt-1 text-sm text-muted">{ff.legal_name} · Company no. {ff.registration_number||'to be confirmed'} · Sponsor {ff.sponsoring_bank||'to be confirmed'}</p><p className="mt-1 text-xs text-muted">Confirm the legal entity, regulatory status, contacts and services directly with the provider before referral or launch.</p>{ff.commercial_evidence_url&&<a href={ff.commercial_evidence_url} target="_blank" rel="noreferrer" className="mt-1 inline-block text-xs font-semibold underline">View XTRA-CASH provider agreement evidence</a>}</div>
        <div className="flex gap-2"><Button size="sm" variant="secondary" onClick={()=>setProfileEdit(ff)}>Edit profile</Button>{ff.verification_source_url&&<a className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-line px-3 text-xs font-bold" href={ff.verification_source_url} target="_blank" rel="noreferrer">Evidence <ArrowUpRight size={13}/></a>}</div>
      </div>
      <div className="grid gap-2 rounded-xl bg-surface p-3 text-sm sm:grid-cols-3"><div><span className="text-xs text-muted">Onboarding contact</span><b className="block">{ff.contact_name||'To be confirmed'}</b></div><div><span className="text-xs text-muted">Email</span>{ff.contact_email?<a className="block font-semibold underline" href={`mailto:${ff.contact_email}`}>{ff.contact_email}</a>:<b className="block">To be confirmed</b>}</div><div><span className="text-xs text-muted">Phone</span><b className="block">{ff.contact_phone||'To be confirmed'}</b></div></div>
      <div><h3 className="mb-2 text-sm font-extrabold">Products and platforms</h3><div className="divide-y divide-line rounded-xl border border-line">{ff.platforms.map(p=><div key={p.id} className="flex flex-wrap items-center gap-3 p-3"><div className="min-w-0 flex-1"><b className="text-sm">{p.name}</b><p className="text-xs text-muted">{p.service_type} · {p.source_note}</p>{p.evidence_url&&<a href={p.evidence_url} target="_blank" rel="noreferrer" className="text-xs font-semibold underline">Open confirmation evidence</a>}</div><Badge tone={p.status==='PRODUCTION_APPROVED'?'green':p.status==='PROPOSAL_ONLY'?'amber':'blue'}>{p.status.replaceAll('_',' ')}</Badge><Button size="sm" variant="secondary" onClick={()=>setPlatformEdit(p)}>Update evidence</Button></div>)}</div></div>
      <p className="text-xs text-muted">Product names above come from FlexiFusions correspondence/proposal. Each status remains proposal-only until the provider confirms the lender-specific service and supplies evidence.</p>
    </Card>}

    <Card className="space-y-3 p-4">
      <div><h2 className="font-extrabold">Start a lender onboarding case</h2><p className="text-xs text-muted">Creates a draft case only. A referral email is sent separately after the lender’s agency, fees/SLA, data and collection-authority agreements are recorded as executed.</p></div>
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <Field label="Microlender"><select className="h-10 w-full rounded-xl border border-line bg-white px-3 text-sm" value={lenderId} onChange={e=>setLenderId(e.target.value)}><option value="">Select lender…</option>{lenderList.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
        <Field label="FlexiFusions product"><select className="h-10 w-full rounded-xl border border-line bg-white px-3 text-sm" value={platformId} onChange={e=>setPlatformId(e.target.value)}><option value="">Select product…</option>{ff?.platforms.map(p=><option key={p.id} value={p.id}>{p.name} · {p.status.replaceAll('_',' ')}</option>)}</select></Field>
        <Button loading={create.loading} disabled={!lenderId||!platformId} onClick={()=>create.run()}><Plus size={15} className="mr-2"/>Create draft case</Button>
      </div>
      {create.error&&<Alert tone="red">{create.error}</Alert>}
    </Card>

    <Card className="p-4"><div className="mb-3"><h2 className="font-extrabold">Microlender provider cases</h2><p className="text-xs text-muted">Each lender has its own provider case, contract and service approval. Provider approval does not activate XTRA-CASH payment rails.</p></div>
      {cases.loading&&!cases.data?<Loading/>:cases.error?<Alert tone="red">{cases.error}</Alert>:!cases.data?.length?<p className="py-6 text-center text-sm text-muted">No provider cases yet.</p>:<div className="space-y-2">{cases.data.map(c=><div key={c.id} className="rounded-xl border border-line p-3">
        <div className="flex flex-wrap items-center gap-2"><div className="min-w-0 flex-1"><Link className="font-bold underline" href={`/lenders/${c.lender_id}`}>{c.lender_name}</Link><p className="text-xs text-muted">{c.platform_name} · {c.provider_name} · {c.id.slice(0,8)}</p></div><Badge tone={c.referral_ready?'green':'amber'}>{c.referral_ready?'Referral ready':'Agreements needed'}</Badge><StatusBadge status={c.status}/></div>
        <p className="mt-2 text-xs text-muted">Next: {c.next_action}{c.provider_reference?` · Provider ref ${c.provider_reference}`:''}</p>
        {c.communications?.length>0&&<p className="mt-1 text-xs text-muted">Last email: {c.communications[0].recipient} · {c.communications[0].status}{c.communications[0].attachments?.length?` · ${c.communications[0].attachments.length} file(s)`:''}{c.communications[0].sent_at?` · ${new Date(c.communications[0].sent_at).toLocaleString('en-ZA')}`:''}{c.communications[0].error_code?` · ${c.communications[0].error_code}`:''}</p>}
        <div className="mt-3 flex flex-wrap gap-2"><Button size="sm" variant="secondary" onClick={()=>setCaseEdit(c)}>Update case</Button>{!c.communications?.some(m=>m.subject.startsWith('Partner onboarding enquiry'))&&<Button size="sm" variant="secondary" disabled={sendIntro.loading} onClick={()=>setIntroCase(c)}><Mail size={14} className="mr-2"/>Start partner enquiry</Button>}<Button size="sm" disabled={!c.referral_ready||sendReferral.loading} loading={sendReferral.loading&&sendCase?.id===c.id} onClick={()=>setSendCase(c)}><Mail size={14} className="mr-2"/>Send referral to FlexiFusions</Button></div>
        {sendIntro.error&&<Alert tone="red">{sendIntro.error}</Alert>}
      </div>)}</div>}
    </Card>

    <Modal open={!!introCase} title="Start partner enquiry" onClose={()=>{if(!sendIntro.loading)setIntroCase(null);}}>
      {introCase&&<div className="space-y-3">
        <p className="text-sm">Send an onboarding enquiry for {introCase.lender_name} to FlexiFusions and copy the XTRA-CASH contact. No private documents will be attached.</p>
        {sendIntro.error&&<Alert tone="red">{sendIntro.error}</Alert>}
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={()=>setIntroCase(null)}>Cancel</Button><Button loading={sendIntro.loading} onClick={()=>sendIntro.run(introCase.id)}>Send enquiry</Button></div>
      </div>}
    </Modal>

    <Modal open={!!platformEdit} title={`Update ${platformEdit?.name??'platform'} evidence`} onClose={()=>{if(!updatePlatform.loading)setPlatformEdit(null);}}>
      {platformEdit&&<form className="space-y-3" onSubmit={e=>{e.preventDefault();updatePlatform.run(e.currentTarget);}}>
        <Field label="Status"><select name="status" defaultValue={platformEdit.status} className="h-10 w-full rounded-xl border border-line bg-white px-3 text-sm">{platformStatuses.map(v=><option key={v}>{v}</option>)}</select></Field>
        <Field label="Provider evidence or confirmation note"><Input name="sourceNote" required minLength={3} maxLength={2000} defaultValue={platformEdit.source_note}/></Field>
        <Field label="Evidence link (optional)"><Input name="evidenceUrl" type="url" maxLength={2000} defaultValue={platformEdit.evidence_url??''} placeholder="https://..."/></Field>
        <Alert tone="blue">Only mark a product confirmed or production-approved from written FlexiFusions evidence. This does not enable a payment rail.</Alert>
        {updatePlatform.error&&<Alert tone="red">{updatePlatform.error}</Alert>}
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={()=>setPlatformEdit(null)}>Cancel</Button><Button type="submit" loading={updatePlatform.loading}>Save evidence</Button></div>
      </form>}
    </Modal>

    <Modal open={!!profileEdit} title="Update FlexiFusions provider profile" onClose={()=>{if(!updateProfile.loading)setProfileEdit(null);}}>
      {profileEdit&&<form className="space-y-3" onSubmit={e=>{e.preventDefault();updateProfile.run(e.currentTarget);}}>
        <Field label="Commercial relationship"><select name="commercialStatus" defaultValue={profileEdit.commercial_status} className="h-10 w-full rounded-xl border border-line bg-white px-3 text-sm">{['DISCOVERED','OUTREACH','ONBOARDING','CONTRACTED','SUSPENDED'].map(v=><option key={v}>{v}</option>)}</select></Field>
        <Field label="Provider contact name"><Input name="contactName" required minLength={2} maxLength={160} defaultValue={profileEdit.contact_name??''}/></Field>
        <Field label="Provider contact email"><Input name="contactEmail" type="email" required defaultValue={profileEdit.contact_email??''}/></Field>
        <Field label="Provider contact phone"><Input name="contactPhone" maxLength={30} defaultValue={profileEdit.contact_phone??''} placeholder="Confirm the complete number with the provider"/></Field>
        <Field label="Evidence link for provider agreement"><Input name="commercialEvidenceUrl" type="url" maxLength={2000} defaultValue={profileEdit.commercial_evidence_url??''} placeholder="https://..."/></Field>
        <Field label="Relationship note"><Input name="notes" maxLength={3000} defaultValue={profileEdit.notes}/></Field>
        <Alert tone="blue">The SARB listing is a separate verified fact. Marking the commercial relationship as contracted requires a link to the executed XTRA-CASH–provider agreement; it still does not enable live collections.</Alert>
        {updateProfile.error&&<Alert tone="red">{updateProfile.error}</Alert>}
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={()=>setProfileEdit(null)}>Cancel</Button><Button type="submit" loading={updateProfile.loading}>Save profile</Button></div>
      </form>}
    </Modal>

    <Modal open={!!caseEdit} title="Update provider case" onClose={()=>{if(!updateCase.loading)setCaseEdit(null);}}>
      {caseEdit&&<div className="space-y-4"><form className="space-y-3" onSubmit={e=>{e.preventDefault();updateCase.run(e.currentTarget);}}>
        <Field label="Status"><select name="status" defaultValue={caseEdit.status} className="h-10 w-full rounded-xl border border-line bg-white px-3 text-sm">{caseStatuses.map(v=><option key={v}>{v}</option>)}</select></Field>
        <Field label="FlexiFusions case reference"><Input name="providerReference" maxLength={120} defaultValue={caseEdit.provider_reference??''} placeholder="Example: FF-CASE-12345"/></Field>
        <Field label="Secure provider application link"><Input name="secureIntakeUrl" type="url" maxLength={2000} defaultValue={caseEdit.secure_intake_url??''} placeholder="https://..."/></Field>
        <Field label="Next action"><Input name="nextAction" required minLength={3} maxLength={500} defaultValue={caseEdit.next_action}/></Field>
        <Field label="Notes"><Input name="notes" maxLength={3000} defaultValue={caseEdit.notes}/></Field>
        {updateCase.error&&<Alert tone="red">{updateCase.error}</Alert>}
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={()=>setCaseEdit(null)}>Cancel</Button><Button type="submit" loading={updateCase.loading}>Save case</Button></div>
      </form><ProviderCaseDocuments caseId={caseEdit.id} lenderId={caseEdit.lender_id} lenderName={caseEdit.lender_name} secureIntakeUrl={caseEdit.secure_intake_url}/><PaymentPartnerMail lenderId={caseEdit.lender_id} lenderName={caseEdit.lender_name} caseFilter={caseEdit.id}/></div>}
    </Modal>

    <Modal open={!!sendCase} title="Send lender referral to FlexiFusions?" onClose={()=>{if(!sendReferral.loading)setSendCase(null);}}>
      {sendCase&&<div className="space-y-3"><Alert tone="amber">This sends a real email to {ff?.contact_email}. It includes the microlender’s legal name, business registration/NCR references, business contact details, product request and case reference. No ID documents, bank proofs, borrower data or payment credentials are attached.</Alert><p className="text-sm">The lender’s signed agency, fee/SLA, data-processing and collection-authority records are present. FlexiFusions will still conduct its own review and may decline or request additional information.</p>{sendReferral.error&&<Alert tone="red">{sendReferral.error}</Alert>}<div className="flex justify-end gap-2"><Button variant="secondary" disabled={sendReferral.loading} onClick={()=>setSendCase(null)}>Cancel</Button><Button loading={sendReferral.loading} onClick={()=>sendReferral.run(sendCase.id)}><Mail size={15} className="mr-2"/>Send referral</Button></div></div>}
    </Modal>
  </div>;
}
