'use client';
import { LenderProductPreparation } from '@xtra/ui';
import { PaymentPartnerMail, PartnerSignedDocuments, type MailRef } from './PaymentPartnerMail';

import Link from 'next/link';
import { FeeCommitment } from './FeeCommitment';
import { ProviderAgreements } from './ProviderAgreements';
import { LenderCapacity } from '@xtra/ui';
import { use, useRef, useState } from 'react';
import { ArrowLeft, FileText } from 'lucide-react';
import { bpsToPercent, DOCUMENT_LABELS, type DocumentType, formatZAR } from '@xtra/shared';
import { useDocumentView, LenderDocumentRecord, LogoEditor, PartnerChecklist, AgencyContract, LenderActivitySummary, WorkspaceDashboard, Alert, Badge, Button, Card, Field, Input, Loading, Modal, PageHeader, RecordActions, Stat, StatusBadge, Table, Tabs, Textarea, useAction, useApi, useAuth, useToast } from '@xtra/ui';

export default function LenderDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { client, me } = useAuth();
  const toast = useToast();
  const replacement=useRef<HTMLInputElement>(null);
  const replacementType=useRef<DocumentType|null>(null);
  const replaceDocument=useAction(async(file:File)=>{
    if(!replacementType.current)return;
    const data=new FormData();data.set('type',replacementType.current);data.set('file',file);
    await client.request('POST',`/lender-onboarding/organisations/${id}/documents`,data);
    toast('Replacement uploaded as a new version');await lender.reload();
  });
  const lender = useApi((c) => c.admin.lender(id), [id]);
  const [mailFiles,setMailFiles]=useState<MailRef[]>([]),[mailOpen,setMailOpen]=useState(0);
  const documentView = useDocumentView(lender.data?.documents ?? []);
  const invitation = useApi(c => c.request<{ status: string | null; error_code: string | null; claimed_at: string | null } | null>(
    'GET', '/lender-onboarding/organisations/' + id + '/invitation-delivery'), [id]);
  const [requesting,setRequesting]=useState(false);
  const [message,setMessage]=useState('Please sign in to your XTRA-CASH lender profile and upload the outstanding documents.');
  const requestDocuments=useAction(async()=>{
    const result=await client.request<{kind:string}>('POST',`/lender-onboarding/organisations/${id}/message`,{message});
    toast(result.kind==='invitation'?'Registration invitation queued':'Document request queued');
    setRequesting(false);
    void invitation.reload();
  });
  const submitRecord=useAction(async ()=>{
    await client.request('POST',`/lender-onboarding/organisations/${id}/submit`);
    toast('Submitted for accreditation review');
    await lender.reload();
  });
  const upload=useAction(async(form:HTMLFormElement)=>{
    await client.request('POST',`/lender-onboarding/organisations/${id}/documents`,new FormData(form));
    form.reset();
    toast('Document uploaded for review');
    await lender.reload();
  });
  const [decision, setDecision] = useState<string | null>(null);
  const [reviewTab, setReviewTab] = useState<'documents' | 'offers'>('documents');
  const [notes, setNotes] = useState('');
  const [ncr, setNcr] = useState('');
  const [companyEdit,setCompanyEdit]=useState<{name:string;registrationNumber:string}|null>(null);
  const [documentDecision, setDocumentDecision] = useState<{ id: string; status: 'ACCEPTED' | 'REJECTED'; name: string } | null>(null);
  const [documentComment, setDocumentComment] = useState('');
  const updateOffer = useAction(async (offerId: string, active: boolean, suspended = false) => {
    await client.request('POST', `/admin/offers/${offerId}/active`, { active, suspended });
    await lender.reload();
  });
  const updateFallback = useAction(async (offerId: string, active: boolean) => {
    await client.request('POST', `/admin/offers/${offerId}/welcome-fallback`, { active });
    await lender.reload();
  });

  const review = useAction(async () => {
    await client.admin.reviewLender(id, decision!, notes || undefined);
    toast(`Lender ${decision!.toLowerCase().replace('_', ' ')}`);
    setDecision(null);
    setNotes('');
    lender.reload();
  });
  const saveNcr = useAction(async () => {
    await client.request('POST', `/admin/lenders/${id}/ncr`, { ncrNumber: ncr });
    toast('NCR number captured');
    lender.reload();
  });
  const saveCompanyDetails=useAction(async()=>{
    if(!companyEdit) return;
    await client.request('PUT',`/admin/lenders/${id}/company-details`,companyEdit);
    toast('Company details corrected from the official record');
    setCompanyEdit(null);
    await lender.reload();
  });
  const docReview = useAction(async (docId: string, status: 'ACCEPTED' | 'REJECTED', comment?: string) => {
    await client.admin.reviewDocument(id, docId, status, comment);
    toast(status === 'ACCEPTED' ? 'Document accepted' : 'Document rejected');
    setDocumentDecision(null);
    setDocumentComment('');
    lender.reload();
  });

  if (!lender.data) return lender.error ? <Alert tone="red">{lender.error}</Alert> : <Loading />;
  const l = lender.data;
  const st = l.accreditationStatus;
  return (
    <div className="space-y-6">
      <Link href="/lenders" className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink"><ArrowLeft className="h-4 w-4" /> Lenders</Link>
      {(l.agencyOnboarding || l.accreditationStatus === 'ACCREDITED') &&
        <a href="#agency-agreement" className="inline-flex items-center gap-2 rounded-xl border border-line px-3 py-2 text-sm font-semibold text-brand-purple">
          <FileText size={16}/> Lender agency agreement
        </a>}
      {invitation.data && <Card className="flex flex-wrap items-center gap-2 text-sm">
        <strong>Registration invitation</strong>
        <span>{invitation.data.claimed_at ? 'Accepted by lender' :
          invitation.data.status === 'ACCEPTED' ? 'Accepted by email provider' :
          invitation.data.status === 'FAILED' ? 'Email attempt failed' : invitation.data.status || 'Queued'}</span>
        {invitation.data.error_code && <span className="text-muted">{invitation.data.error_code}</span>}
        <Button size="sm" variant="secondary" loading={invitation.loading} onClick={() => invitation.reload()}>Refresh status</Button>
      </Card>}
      <PageHeader
        title={l.name}
        subtitle={`${l.registrationNumber ?? 'No CIPC no.'} · ${l.ncrNumber ?? 'No NCR no.'} · ${l.contactEmail} · ${l.contactPhone}`}
        actions={
          <div className="flex items-center gap-2">
            <StatusBadge status={st} />
            <RecordActions label={`Actions for ${l.name}`} actions={[
              ...(me?.roles.includes('SUPER_ADMIN')?[{label:'Correct company details',onSelect:()=>setCompanyEdit({name:l.name,registrationNumber:l.registrationNumber??''})}]:[]),
              {label:'Request documents or resend invitation',onSelect:()=>setRequesting(true)},
              ...(['DRAFT','REJECTED'].includes(st)?[{label:'Submit completed record',onSelect:()=>submitRecord.run(),disabled:submitRecord.loading}]:[]),
              ...(st === 'SUBMITTED' ? [{ label: 'Start accreditation review', onSelect: () => setDecision('UNDER_REVIEW') }] : []),
              ...(!l.agencyOnboarding && ['SUBMITTED', 'UNDER_REVIEW', 'SUSPENDED', 'REJECTED'].includes(st) ? [{ label: 'Accredit lender', onSelect: () => setDecision('ACCREDITED') }] : []),
              ...(['SUBMITTED', 'UNDER_REVIEW'].includes(st) ? [{ label: 'Reject lender', onSelect: () => setDecision('REJECTED') }] : []),
              ...(st === 'ACCREDITED' ? [{ label: 'Suspend lender', onSelect: () => setDecision('SUSPENDED') }] : []),
            ]} />
          </div>
        }
      />
      <LenderActivitySummary lenderId={id}/>
      <WorkspaceDashboard scope="office" lenderId={id}/>
      {submitRecord.error&&<Alert tone="red">{submitRecord.error}</Alert>}
      {requesting&&<Modal open title="Contact lender" onClose={()=>{if(!requestDocuments.loading)setRequesting(false);}}>
        <form className="space-y-3" onSubmit={e=>{e.preventDefault();requestDocuments.run();}}>
          <p className="text-sm text-muted">Unregistered lenders receive a fresh invitation. Registered lenders receive your message with a secure profile link.</p>
          <Field label="Document request"><Textarea value={message} onChange={e=>setMessage(e.target.value)} required maxLength={1000}/></Field>
          {requestDocuments.error&&<Alert tone="red">{requestDocuments.error}</Alert>}
          <Button type="submit" loading={requestDocuments.loading}>Queue email</Button>
        </form>
      </Modal>}
      {companyEdit&&<Modal open title="Correct company details" onClose={()=>{if(!saveCompanyDetails.loading)setCompanyEdit(null);}}>
        <div className="space-y-3"><Alert tone="amber">Use the current official CIPC record. This correction is audit-logged and does not change lender accreditation or signed agreements.</Alert>
          <Field label="Legal company name"><Input value={companyEdit.name} onChange={e=>setCompanyEdit({...companyEdit,name:e.target.value})} maxLength={160}/></Field>
          <Field label="CIPC registration number"><Input value={companyEdit.registrationNumber} onChange={e=>setCompanyEdit({...companyEdit,registrationNumber:e.target.value})} maxLength={32}/></Field>
          {saveCompanyDetails.error&&<Alert tone="red">{saveCompanyDetails.error}</Alert>}
          <div className="flex justify-end gap-2"><Button variant="secondary" disabled={saveCompanyDetails.loading} onClick={()=>setCompanyEdit(null)}>Cancel</Button><Button loading={saveCompanyDetails.loading} disabled={companyEdit.name.trim().length<2||companyEdit.registrationNumber.trim().length<6} onClick={()=>saveCompanyDetails.run()}>Save correction</Button></div>
        </div>
      </Modal>}
      <PaymentPartnerMail lenderId={id} lenderName={l.name} selected={mailFiles} openSignal={mailOpen} onDrafted={()=>setMailFiles([])}/>
      <PartnerChecklist entityKey={id} office />
      <LenderProductPreparation lenderId={id} />
      {l.agencyOnboarding && <LogoEditor lenderId={id}/>}
      {(l.agencyOnboarding || l.accreditationStatus === 'ACCREDITED') && <AgencyContract lenderId={id} />}
      {me?.roles.some(r => r === 'ADMIN' || r === 'SUPER_ADMIN') && <ProviderAgreements lenderId={id} />}
      {!l.agencyOnboarding && <><FeeCommitment lenderId={id} />
      <LenderCapacity path={`/admin/lenders/${id}/capacity`} /></>}
      {l.assistedAccreditation && (
        <Alert tone={l.accreditationFeePaid ? 'blue' : 'amber'} title="Assisted accreditation">
          Fee {formatZAR(l.accreditationFeeCents)} — {l.accreditationFeePaid ? 'paid' : 'not yet paid (cannot accredit until paid)'}. Compliance helps this lender obtain NCR registration and documents.
          {!l.ncrNumber && (
            <div className="mt-2 flex gap-2">
              <Input className="max-w-52 bg-white" placeholder="NCRCP…" value={ncr} onChange={(e) => setNcr(e.target.value)} />
              <Button size="sm" loading={saveNcr.loading} disabled={!ncr} onClick={() => saveNcr.run()}>Capture NCR no.</Button>
            </div>
          )}
        </Alert>
      )}
      {l.reviewNotes && <Alert tone="blue" title="Review notes">{l.reviewNotes}</Alert>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat href="/funding" label="Available" value={formatZAR(l.stats.availableCents)} sub={`${formatZAR(l.stats.totalLoadedCents)} loaded`} />
        <Stat href="/loans" label="Outstanding" value={formatZAR(l.stats.outstandingCents)} sub={`${l.stats.activeLoans} active loans`} />
        <Stat href="/loans" label="In arrears" value={l.stats.loansInArrears} />
        <Stat href="/loans" label="Repaid to lender" value={formatZAR(l.stats.totalRepaidCents)} />
      </div>
      <div id="lender-review" className="min-w-0 space-y-3">
        <Tabs value={reviewTab} onChange={setReviewTab} tabbed idPrefix="lender-review-tab" options={[
          { value: 'documents', label: 'Documents', count: l.documents?.length ?? 0 },
          { value: 'offers', label: 'Offers', count: l.offers.length },
        ]} />
        {reviewTab === 'documents' && <div id="lender-review-tab-panel-documents" role="tabpanel" aria-labelledby="lender-review-tab-documents" tabIndex={0}><Card id="accreditation-documents" className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3"><h2 className="font-bold">Documents</h2><Button size="sm" variant="secondary" disabled={!mailFiles.length} onClick={()=>{setMailOpen(n=>n+1);}}>Draft email to payment partner ({mailFiles.length})</Button></div>
          <input ref={replacement} type="file" className="hidden" accept="application/pdf,image/jpeg,image/png"
            onChange={e=>{const file=e.target.files?.[0];if(file)void replaceDocument.run(file);e.currentTarget.value='';}}/>
          {replaceDocument.error&&<Alert tone="red">{replaceDocument.error}</Alert>}
          <form className="space-y-2 rounded-xl border border-line p-3" onSubmit={e=>{e.preventDefault();upload.run(e.currentTarget);}}>
            <Field label="Document type"><select name="type" required className="w-full rounded-xl border border-line p-2">
              {Object.entries(DOCUMENT_LABELS).map(([key,label])=><option value={key as DocumentType} key={key}>{label}</option>)}
            </select></Field>
            <Field label="Document file" hint="PDF, JPG or PNG up to 4 MB"><Input name="file" type="file" required accept="application/pdf,image/jpeg,image/png"/></Field>
            {upload.error&&<Alert tone="red">{upload.error}</Alert>}
            <Button size="sm" type="submit" loading={upload.loading}>Upload for lender</Button>
          </form>
          <PartnerSignedDocuments lenderId={id} selected={mailFiles} onChange={setMailFiles}/>
          {documentView.controls}
          {!(l.documents ?? []).some(documentView.matches) && <p className="text-sm text-muted">No documents in this view.</p>}
          <div className="divide-y divide-line">
            {(l.documents ?? []).filter(documentView.matches).map(d=><div key={d.id} className="flex items-start gap-3"><input type="checkbox" aria-label={'Select '+d.fileName+' for partner email'} className="mt-5 h-5 w-5 shrink-0" checked={mailFiles.some(f=>f.id===d.id)} onChange={e=>setMailFiles(files=>e.target.checked?[...files,{kind:'ACCREDITATION',id:d.id}]:files.filter(f=>f.id!==d.id))}/><div className="min-w-0 flex-1"><LenderDocumentRecord doc={d}
              endpoint={'/admin/lenders/'+id+'/documents/'+d.id} onChange={lender.reload}
              onReplace={()=>{replacementType.current=d.type;replacement.current?.click();}}
              reviewActions={[
                ...(d.status!=='ACCEPTED'?[{label:'Accept document',onSelect:()=>{setDocumentComment('');setDocumentDecision({id:d.id,status:'ACCEPTED',name:DOCUMENT_LABELS[d.type]});}}]:[]),
                ...(d.status!=='REJECTED'?[{label:'Reject with comment',onSelect:()=>{setDocumentComment('');setDocumentDecision({id:d.id,status:'REJECTED',name:DOCUMENT_LABELS[d.type]});}}]:[])
              ]}/></div></div>)}
          </div>
        </Card></div>}
        {reviewTab === 'offers' && <div id="lender-review-tab-panel-offers" role="tabpanel" aria-labelledby="lender-review-tab-offers" tabIndex={0}><Card className="min-w-0">
          <h2 className="mb-3 font-bold">Offers</h2>
          {updateOffer.error && <Alert tone="red">{updateOffer.error}</Alert>}
          {updateFallback.error && <Alert tone="red">{updateFallback.error}</Alert>}
          {l.offers.length === 0 && <p className="text-sm text-muted">No offers.</p>}
          <div className="space-y-2">
            {l.offers.map((o) => (
              <div key={o.id} className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-xl bg-surface px-3 py-2 text-sm">
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{o.name}{o.welcomeFallback ? ' · Platform fallback' : ''}</div>
                  <div className="text-xs text-muted">{bpsToPercent(o.monthlyInterestRateBps)} p/m · {o.termMonths}m · up to {formatZAR(o.maxAmountPerUserCents, { decimals: false })}</div>
                </div>
                <div className="ml-auto flex shrink-0 items-center gap-1">
                  <Badge tone={o.active ? 'green' : 'gray'}>{o.suspended ? 'Suspended' : o.active ? 'Active' : 'Paused'}</Badge>
                  <RecordActions label={`Actions for ${o.name}`} actions={[
                    { label: o.active ? 'Pause' : 'Activate', disabled: updateOffer.loading, onSelect: () => updateOffer.run(o.id, !o.active) },
                    ...(!o.suspended ? [{ label: 'Suspend', disabled: updateOffer.loading, onSelect: () => updateOffer.run(o.id, false, true) }] : []),
                    ...(o.welcomeFallback || (o.welcomeOnly && o.active) ? [{
                      label: o.welcomeFallback ? 'Remove platform fallback' : 'Use as platform fallback',
                      disabled: updateFallback.loading,
                      onSelect: () => updateFallback.run(o.id, !o.welcomeFallback),
                    }] : []),
                  ]} />
                </div>
              </div>
            ))}
          </div>
        </Card></div>}
      </div>
      <div>
        <h2 className="mb-3 font-bold">Funding history</h2>
        <Table
          rows={l.funding}
          empty="No funding"
          columns={[
            { header: 'Date', cell: (f) => new Date(f.createdAt).toLocaleDateString('en-ZA') },
            { header: 'Type', cell: (f) => f.type },
            { header: 'Reference', cell: (f) => <code className="text-xs">{f.reference}</code> },
            { header: 'Amount', align: 'right', cell: (f) => formatZAR(f.amountCents) },
            { header: 'Status', cell: (f) => <StatusBadge status={f.status} /> },
          ]}
        />
      </div>
      <Modal open={!!decision} onClose={() => setDecision(null)} title={`Mark as ${decision?.replace('_', ' ').toLowerCase()}`}>
        <Field label={decision === 'REJECTED' || decision === 'SUSPENDED' ? 'Notes (required, shown to lender)' : 'Notes (optional, shown to lender)'}>
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        {decision === 'ACCREDITED' && <p className="mt-2 text-xs text-muted">Accrediting makes this lender's active offers visible to matching shoppers immediately.</p>}
        {review.error && <div className="mt-3"><Alert tone="red">{review.error}</Alert></div>}
        <Button className="mt-4 w-full" loading={review.loading} onClick={() => review.run()}>Confirm</Button>
      </Modal>
      <Modal open={!!documentDecision} onClose={() => setDocumentDecision(null)} title={`${documentDecision?.status === 'ACCEPTED' ? 'Accept' : 'Reject'} document`}>
        <p className="mb-3 text-sm text-muted">{documentDecision?.name}</p>
        <Field label={documentDecision?.status === 'REJECTED' ? 'Comment (required, visible to lender)' : 'Comment (optional, recorded in audit log)'}>
          <Textarea value={documentComment} onChange={(e) => setDocumentComment(e.target.value)} placeholder={documentDecision?.status === 'REJECTED' ? 'Explain what needs correction.' : 'Add a review note if useful.'} />
        </Field>
        {docReview.error && <div className="mt-3"><Alert tone="red">{docReview.error}</Alert></div>}
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setDocumentDecision(null)}>Cancel</Button>
          <Button variant={documentDecision?.status === 'REJECTED' ? 'danger' : 'primary'} loading={docReview.loading} disabled={documentDecision?.status === 'REJECTED' && documentComment.trim().length < 3} onClick={() => documentDecision && docReview.run(documentDecision.id, documentDecision.status, documentComment.trim() || undefined)}>
            {documentDecision?.status === 'ACCEPTED' ? 'Accept document' : 'Reject document'}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
