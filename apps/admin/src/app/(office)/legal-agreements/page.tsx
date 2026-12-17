'use client';
import { useState } from 'react';
import Link from 'next/link';
import { Download, FileText, RefreshCw } from 'lucide-react';
import { AgreementPdfViewer, Alert, Badge, Button, Card, Field, Input, Loading, Modal, PageHeader, RecordActions, Textarea, useAction, useApi, useAuth, useToast } from '@xtra/ui';

type Agency={id:string;lender_id:string;lender_name:string;version:string;digest:string;issued_at:string;superseded_at:string|null;signatures:number;downloads:number;withdrawal_reason:string|null};
type Uploaded={id:string;lender_id:string;lender_name:string;agreement_type:string;title:string;version:string;status:string;original_name:string|null;source_link:string|null;signed_by:string|null;signed_at:string|null;created_at:string;has_file:boolean};
type LoanAgreement={id:string;application_id:string;status:string;digest:string;created_at:string;lender_name:string;borrower_name:string;signature_protocol:number;lender_signed_at:string|null;accepted_at:string|null};
type Data={agencyContracts:Agency[];uploadedAgreements:Uploaded[];loanAgreements:LoanAgreement[]};
type Template={id:string;agreement_type:string;audience:'LENDER'|'PARTNER';title:string;version:string;terms:string;legal_approval_ref:string;status:string;accepted_count:number};
const agreementTitles:Record<string,string>={
  XTRACASH_AGENCY_SAAS:'XTRA-CASH Agency and Software Services Agreement',
  SERVICE_FEES_SLA:'Service Fees and Service Level Agreement',DATA_PROCESSING:'Data Processing Agreement',
  COLLECTIONS_ADMIN_AUTHORITY:'Collections Administration Authority',PROVIDER_MERCHANT_TERMS:'Provider Merchant Terms',
  PROVIDER_MANDATE_TERMS:'Provider Mandate Terms',WHOLESALE_FACILITY:'Wholesale Lending Facility Agreement',
  BACKUP_STEP_IN:'Backup and Step-in Agreement',NDA_NON_CIRCUMVENTION:'Nondisclosure and Non-circumvention Agreement'
};
type Acceptance={id:string;lender_id:string;lender_name:string;user_id:string;email:string;title:string;agreement_type:string;version:string;digest:string;signature_name:string;accepted_at:string;downloads:number;shares:number;withdrawal_reason:string|null};

export default function LegalAgreementsPage(){
  const {client,me}=useAuth();
  const records=useApi(c=>c.request<Data>('GET','/admin/agency-contracts'),[]);
  const templates=useApi(c=>c.request<Template[]>('GET','/admin/legal-agreements/templates'),[]);
  const acceptances=useApi(c=>c.request<Acceptance[]>('GET','/admin/legal-agreements/acceptances'),[]);
  const downloadAgency=useAction(async(row:Agency,format:'pdf'|'docx'='pdf')=>{
    const blob=await client.blob(`/admin/lenders/${row.lender_id}/agency-contract/${row.id}/export/${format}`);
    const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=`${row.lender_name.replace(/[^a-z0-9]+/gi,'-')}-agency-agreement-${row.version}.${format}`;a.click();setTimeout(()=>URL.revokeObjectURL(url),60_000);
    await records.reload();
  });
  const requestLoan=useAction(async(row:LoanAgreement)=>{
    await client.request('POST','/personal-loans/applications/'+row.application_id+'/request-signature',{});
    toast('Signing request sent.');
  });
  const downloadLoan=useAction(async(row:LoanAgreement)=>{
    const blob=await client.blob('/personal-loans/applications/'+row.application_id+'/agreement-pdf');
    const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='loan-agreement-'+row.application_id+'.pdf';a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);
  });
  const downloadUploaded=useAction(async(row:Uploaded)=>{
    const blob=await client.blob(`/admin/lenders/${row.lender_id}/agreements/${row.id}/file`);
    const url=URL.createObjectURL(blob);window.open(url,'_blank','noopener,noreferrer');setTimeout(()=>URL.revokeObjectURL(url),60_000);
  });
  const [activityId,setActivityId]=useState('');
  const activity=useApi(c=>activityId?c.request<{action:string;detail:string;occurred_at:string}[]>('GET','/admin/agency-contracts/'+activityId+'/activity'):Promise.resolve([]),[activityId]);
  const [action,setAction]=useState<{kind:'request'|'agency-withdraw'|'acceptance-withdraw';id:string;title:string}|null>(null);
  const [reason,setReason]=useState('');const [confirmed,setConfirmed]=useState(false);const toast=useToast();
  const manage=useAction(async()=>{
    if(!action)return;
    const path=action.kind==='request' ? '/admin/agency-contracts/'+action.id+'/request-signature' :
      action.kind==='agency-withdraw' ? '/admin/agency-contracts/'+action.id+'/withdraw' : '/admin/legal-agreements/acceptances/'+action.id+'/withdraw';
    await client.request('POST',path,action.kind==='request'?{}:{reason,confirmed});
    setAction(null);setReason('');setConfirmed(false);
    await Promise.all([records.reload(),acceptances.reload()]);toast(action.kind==='request'?'Signing request completed.':'Agreement withdrawn from active use.');
  });
  const openAction=(kind:'request'|'agency-withdraw'|'acceptance-withdraw',id:string,title:string)=>{setReason('');setConfirmed(false);setAction({kind,id,title});};
  if(!records.data)return records.error?<Alert tone="red">{records.error}</Alert>:<Loading/>;
  return <div className="space-y-5">
    <PageHeader title="Legal agreements" subtitle="Current and historical lender agreements, signatures and on-demand download activity." actions={<Button variant="secondary" onClick={()=>records.reload()}><RefreshCw size={14} className="mr-2"/>Refresh</Button>}/>
    <PlatformAgreementManager templates={templates.data??[]} acceptances={acceptances.data??[]} onWithdraw={a=>openAction('acceptance-withdraw',a.id,a.title)} reload={()=>Promise.all([templates.reload(),acceptances.reload()])}/>
    <Card className="grid gap-3 p-4 sm:grid-cols-2"><Link href="/terms" target="_blank" className="rounded-xl border border-line p-3 hover:bg-surface"><b>XTRA-CASH Terms & Conditions</b><p className="text-xs text-muted">Open the active customer terms</p></Link><Link href="/privacy" target="_blank" className="rounded-xl border border-line p-3 hover:bg-surface"><b>Privacy Policy</b><p className="text-xs text-muted">Open the active privacy notice</p></Link></Card>
    <Card className="space-y-3 p-4"><div className="flex items-center gap-2"><FileText size={18} className="text-violet-700"/><div><h2 className="font-bold">Dynamic platform agreements</h2><p className="text-xs text-muted">The issued content is snapshotted per lender; generated copies include only signatures already recorded against that version.</p></div></div>
      {!records.data.agencyContracts.length?<p className="text-sm text-muted">No lender agency agreements have been issued.</p>:<div className="divide-y divide-line rounded-xl border border-line">{records.data.agencyContracts.map(row=><div key={row.id} className="flex flex-wrap items-center gap-3 p-3"><div className="min-w-0 flex-1"><Link href={`/lenders/${row.lender_id}`} className="font-bold underline">{row.lender_name}</Link><p className="text-xs text-muted">Version {row.version} · issued {new Date(row.issued_at).toLocaleDateString('en-ZA')} · {row.signatures}/2 signatures · {row.downloads} downloads</p><p className="truncate text-[10px] text-muted">SHA-256 {row.digest}</p></div><Badge tone={row.superseded_at?'gray':row.signatures===2?'green':'amber'}>{row.withdrawal_reason?'Withdrawn':row.superseded_at?'Superseded':row.signatures===2?'Executed':'Awaiting signature'}</Badge><AgreementPdfViewer previewPath={'/admin/lenders/'+row.lender_id+'/agency-contract/'+row.id+'/preview'}
        downloadPath={'/admin/lenders/'+row.lender_id+'/agency-contract/'+row.id+'/export/pdf'} filename="agency-agreement.pdf" label={row.signatures?'View signed PDF':'View PDF'}/>
      <RecordActions label={'Actions for '+row.lender_name} actions={[
        {label:'View lender',href:'/lenders/'+row.lender_id},
        {label:'View activity',onSelect:()=>setActivityId(row.id)},
        {label:'Download PDF',disabled:downloadAgency.loading||!me?.roles.includes('SUPER_ADMIN'),onSelect:()=>downloadAgency.run(row)},
        {label:'Download Word copy',disabled:downloadAgency.loading||!me?.roles.includes('SUPER_ADMIN'),onSelect:()=>downloadAgency.run(row,'docx')},
        ...(!row.superseded_at&&row.signatures<2&&me?.roles.includes('SUPER_ADMIN')?[{label:'Request signature',onSelect:()=>openAction('request',row.id,row.lender_name)}]:[]),
        ...(!row.superseded_at&&me?.roles.includes('SUPER_ADMIN')?[{label:'Revoke / withdraw',onSelect:()=>openAction('agency-withdraw',row.id,row.lender_name)}]:[])
      ]}/></div>)}</div>}
      {downloadAgency.error&&<Alert tone="red">{downloadAgency.error}</Alert>}
    </Card>
    <Card className="space-y-3 p-4"><h2 className="font-bold">Loan agreements</h2>
      {!records.data.loanAgreements?.length?<p className="text-sm text-muted">No loan agreements yet.</p>:
        <div className="divide-y divide-line rounded-xl border border-line">{records.data.loanAgreements.map(row=>
          <div key={row.id} className="flex items-center gap-3 p-3">
            <div className="min-w-0 flex-1"><b>{row.borrower_name} · {row.lender_name}</b>
              <p className="text-xs text-muted">{row.status} · {row.lender_signed_at?'Lender signed':row.signature_protocol===2?'Awaiting lender':'Earlier signing process'} · {row.accepted_at?'Borrower signed':'Borrower pending'}</p></div>
            <RecordActions label={'Loan agreement actions for '+row.borrower_name} actions={[
              {label:'View application',href:'/applications/'+row.application_id},
              {label:'Download PDF',disabled:downloadLoan.loading,onSelect:()=>downloadLoan.run(row)},
              ...(row.status==='OFFERED'&&me?.roles.includes('SUPER_ADMIN')?[{label:'Request signature',disabled:requestLoan.loading,onSelect:()=>requestLoan.run(row)}]:[])
            ]}/>
          </div>)}</div>}
      {(downloadLoan.error||requestLoan.error)&&<Alert tone="red">{downloadLoan.error||requestLoan.error}</Alert>}
    </Card>
    <Card className="space-y-3 p-4"><div><h2 className="font-bold">Other lender agreements</h2><p className="text-xs text-muted">Executed provider and commercial records attached to lender profiles. These remain the original uploaded files.</p></div>
      {!records.data.uploadedAgreements.length?<p className="text-sm text-muted">No uploaded agreements have been recorded.</p>:<div className="divide-y divide-line rounded-xl border border-line">{records.data.uploadedAgreements.map(row=><div key={row.id} className="flex flex-wrap items-center gap-3 p-3"><div className="min-w-0 flex-1"><Link href={`/lenders/${row.lender_id}`} className="font-bold underline">{row.lender_name}</Link><p className="truncate text-xs text-muted">{row.title} · {row.agreement_type.replaceAll('_',' ')} · {row.version}</p><p className="text-xs text-muted">{row.signed_by?`Signed by ${row.signed_by}${row.signed_at?` · ${new Date(row.signed_at).toLocaleDateString('en-ZA')}`:''}`:row.status.replaceAll('_',' ')}</p></div><Badge tone={row.status==='EXECUTED'?'green':'amber'}>{row.status.replaceAll('_',' ')}</Badge><RecordActions label={'Actions for '+row.title} actions={[
        {label:'View lender',href:'/lenders/'+row.lender_id},
        ...(row.has_file?[{label:'Open original',disabled:downloadUploaded.loading,onSelect:()=>downloadUploaded.run(row)}]:[])
      ]}/></div>)}</div>}
      {downloadUploaded.error&&<Alert tone="red">{downloadUploaded.error}</Alert>}
    </Card>
    <Modal open={!!activityId} title="Agreement activity" onClose={()=>setActivityId('')}>
      {activity.loading?<Loading/>:activity.error?<Alert tone="red">{activity.error}</Alert>:!activity.data?.length?<p className="text-sm text-muted">No activity recorded.</p>:
        <div className="divide-y divide-line">{activity.data.map((e,i)=><div key={i} className="flex justify-between gap-3 py-2 text-sm"><span><b>{e.action.replaceAll('_',' ')}</b> · {e.detail}</span><span className="text-muted">{new Date(e.occurred_at).toLocaleString('en-ZA')}</span></div>)}</div>}
    </Modal>
    <Modal open={!!action} title={action?.kind==='request'?'Request signature':'Withdraw agreement'} onClose={()=>{if(!manage.loading)setAction(null);}}>
      <div className="space-y-4"><p className="font-semibold">{action?.title}</p>
      {action?.kind==='request'?<p className="text-sm text-muted">Send an email and notification to the next named signatory with a secure link to review and sign.</p>:<>
        <p className="text-sm text-muted">Remove this version from active use. The signed record remains available for audit. Withdrawal does not terminate legal obligations.</p>
        <Field label="Reason"><Textarea value={reason} onChange={e=>setReason(e.target.value)} minLength={10} maxLength={1000}/></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>Confirm withdrawal from active use</label>
      </>}
      {manage.error&&<Alert tone="red">{manage.error}</Alert>}
      <div className="flex justify-end gap-2"><Button variant="secondary" onClick={()=>setAction(null)}>Cancel</Button><Button loading={manage.loading} disabled={action?.kind!=='request'&&(!confirmed||reason.trim().length<10)} onClick={()=>manage.run()}>{action?.kind==='request'?'Send request':'Withdraw'}</Button></div></div>
    </Modal>
  </div>;
}

function PlatformAgreementManager({templates,acceptances,reload,onWithdraw}:{templates:Template[];acceptances:Acceptance[];reload:()=>Promise<unknown>;onWithdraw:(a:Acceptance)=>void}){
  const {client,me}=useAuth();const toast=useToast();const [open,setOpen]=useState(false);const [source,setSource]=useState<Template|null>(null);const [share,setShare]=useState<Acceptance|null>(null);const [recipient,setRecipient]=useState('');
  const [type,setType]=useState('XTRACASH_AGENCY_SAAS');
  const [title,setTitle]=useState(agreementTitles.XTRACASH_AGENCY_SAAS);
  const [version,setVersion]=useState('1.0');
  function suggestVersion(t:string){
    const versions=templates.filter(x=>x.agreement_type===t).map(x=>Number(x.version)).filter(Number.isFinite);
    return (versions.length?Math.max(...versions)+1:1).toFixed(1);
  }
  function prepare(t?:Template){
    const next=t?.agreement_type??'XTRACASH_AGENCY_SAAS';
    setSource(t??null);setType(next);setTitle(t?.title??agreementTitles[next]??next);setVersion(suggestVersion(next));setOpen(true);
  }
  const create=useAction(async(form:HTMLFormElement)=>{const d=new FormData(form);await client.request('POST','/admin/legal-agreements/templates',{agreementType:d.get('agreementType'),audience:d.get('audience'),title:d.get('title'),version:d.get('version'),terms:d.get('terms'),legalApprovalRef:d.get('legalApprovalRef'),status:d.get('status'),approved:d.get('approved')==='on'});setOpen(false);form.reset();await reload();toast('Agreement version saved.');});
  const activate=useAction(async(id:string)=>{await client.request('POST',`/admin/legal-agreements/templates/${id}/activate`,{approved:true});await reload();toast('Agreement is now active for matching lender profiles.');});
  const retire=useAction(async(id:string)=>{await client.request('POST',`/admin/legal-agreements/templates/${id}/retire`,{});await reload();toast('Agreement retired. Existing signed records remain preserved.');});
  const send=useAction(async()=>{if(!share)throw new Error('Select a signed agreement first.');const result=await client.request<{recipient:string}>('POST',`/admin/legal-agreements/acceptances/${share.id}/share`,{recipient});setShare(null);setRecipient('');await reload();toast(`Signed PDF sent to ${result.recipient}`);});
  return <Card className="space-y-4 p-4">
    <div className="flex flex-wrap items-start gap-2"><div className="min-w-0 flex-1"><h2 className="font-bold">Reusable agreement templates</h2><p className="text-xs text-muted">Publish approved versions once; lender and company details are filled from their shared profiles when each lender reviews the agreement.</p></div><Button size="sm" onClick={()=>prepare()}>Add version</Button></div>
    <p className="rounded-lg bg-surface p-2 text-xs text-muted">Supported fields: {'{{lender.name}}'}, {'{{lender.registrationNumber}}'}, {'{{lender.ncrNumber}}'}, {'{{lender.contactEmail}}'}, {'{{signatory.name}}'}, {'{{platform.name}}'}, {'{{effectiveDate}}'}.</p>
    {!templates.length?<p className="text-sm text-muted">No reusable templates yet. Add the counsel-approved text before making an agreement active.</p>:<div className="divide-y divide-line rounded-xl border border-line">{templates.map(t=><div key={t.id} className="flex flex-wrap items-center gap-2 p-3"><div className="min-w-0 flex-1"><b>{t.title}</b><p className="text-xs text-muted">{t.agreement_type.replaceAll('_',' ')} · {t.audience} · v{t.version} · legal ref {t.legal_approval_ref} · {t.accepted_count} signed</p></div><details className="w-full text-sm"><summary className="cursor-pointer">Read agreement</summary><p className="mt-2 whitespace-pre-wrap">{t.terms}</p></details><Badge tone={t.status==='ACTIVE'?'green':t.status==='RETIRED'?'gray':'amber'}>{t.status}</Badge>{t.status==='DRAFT'&&<Button size="sm" variant="secondary" onClick={()=>prepare(t)}>Prepare new version</Button>}{t.status!=='ACTIVE'&&t.status!=='RETIRED'&&!t.legal_approval_ref.startsWith('PENDING')&&<Button size="sm" disabled={!me?.roles.some(r=>r==='ADMIN'||r==='SUPER_ADMIN')||activate.loading} onClick={()=>activate.run(t.id)}>Activate</Button>}{t.status==='ACTIVE'&&<Button size="sm" variant="secondary" disabled={retire.loading} onClick={()=>retire.run(t.id)}>Retire</Button>}</div>)}</div>}
    {!!acceptances.length&&<div><h3 className="mb-2 text-sm font-bold">Signed and shared agreements</h3><div className="divide-y divide-line rounded-xl border border-line">{acceptances.map(a=><div key={a.id} className="flex flex-wrap items-center gap-2 p-3"><div className="min-w-0 flex-1"><b>{a.lender_name} · {a.title}</b><p className="text-xs text-muted">{a.agreement_type.replaceAll('_',' ')} · v{a.version} · signed by {a.signature_name} · {new Date(a.accepted_at).toLocaleDateString('en-ZA')} · {a.downloads} downloads · {a.shares} shares</p></div>{a.withdrawal_reason&&<Badge tone="gray">Withdrawn</Badge>}
      <AgreementPdfViewer previewPath={'/admin/legal-agreements/acceptances/'+a.id+'/preview'}
        downloadPath={'/admin/legal-agreements/acceptances/'+a.id+'/pdf'} filename={a.title+'-signed.pdf'} label="View signed PDF"/>
      <RecordActions label={'Actions for '+a.title} actions={[
        {label:'Download PDF',onSelect:()=>{void client.blob('/admin/legal-agreements/acceptances/'+a.id+'/pdf').then(blob=>{const url=URL.createObjectURL(blob);const x=document.createElement('a');x.href=url;x.download=a.title+'-signed.pdf';x.click();setTimeout(()=>URL.revokeObjectURL(url),60000);void reload();}).catch(()=>toast('Unable to download agreement.'));}},
        {label:'Send copy',onSelect:()=>{setShare(a);setRecipient(a.email);}},
        ...(!a.withdrawal_reason&&me?.roles.includes('SUPER_ADMIN')?[{label:'Revoke / withdraw',onSelect:()=>onWithdraw(a)}]:[])
      ]}/></div>)}</div></div>}
    <Modal open={open} title="Add reusable agreement version" onClose={()=>{if(!create.loading)setOpen(false);}}><form key={source?.id??'new'} className="space-y-3" onSubmit={e=>{e.preventDefault();create.run(e.currentTarget);}}>
      <div className="grid gap-3 sm:grid-cols-2"><Field label="Agreement type"><select name="agreementType" value={type} onChange={e=>{const next=e.target.value;setType(next);setTitle(agreementTitles[next]??next);setVersion(suggestVersion(next));}} className="h-10 w-full rounded-xl border border-line bg-white px-3 text-sm">{Object.entries(agreementTitles).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></Field><Field label="Audience"><select name="audience" defaultValue={source?.audience} className="h-10 w-full rounded-xl border border-line bg-white px-3 text-sm"><option>LENDER</option><option>PARTNER</option></select></Field><Field label="Document title"><Input name="title" value={title} onChange={e=>setTitle(e.target.value)} required maxLength={200}/></Field><Field label="Version"><Input name="version" value={version} onChange={e=>setVersion(e.target.value)} required maxLength={40}/></Field><Field label="Legal approval reference"><Input name="legalApprovalRef" required maxLength={150}/></Field><Field label="Status"><select name="status" className="h-10 w-full rounded-xl border border-line bg-white px-3 text-sm"><option value="DRAFT">Draft</option><option value="ACTIVE">Active</option></select></Field></div>
      <Field label="Complete agreement text" hint="Use the supported dynamic fields shown in the template list."><Textarea name="terms" defaultValue={source?.terms} required minLength={150} maxLength={22000} rows={12}/></Field><label className="flex gap-2 text-sm"><input type="checkbox" name="approved" required/>I confirm this wording and approval reference have been approved for use.</label>{create.error&&<Alert tone="red">{create.error}</Alert>}<div className="flex justify-end gap-2"><Button variant="secondary" onClick={()=>setOpen(false)}>Cancel</Button><Button type="submit" loading={create.loading}>Save version</Button></div>
    </form></Modal>
    <Modal open={!!share} title="Send signed agreement copy" onClose={()=>{if(!send.loading)setShare(null);}}><div className="space-y-3"><Alert tone="amber">This sends the signed PDF to the entered recipient. Confirm they are authorised to receive it.</Alert><Field label="Recipient email"><Input type="email" value={recipient} onChange={e=>setRecipient(e.target.value)} required/></Field>{send.error&&<Alert tone="red">{send.error}</Alert>}<div className="flex justify-end gap-2"><Button variant="secondary" disabled={send.loading} onClick={()=>setShare(null)}>Cancel</Button><Button disabled={!recipient} loading={send.loading} onClick={()=>send.run()}>Send signed PDF</Button></div></div></Modal>
  </Card>;
}
