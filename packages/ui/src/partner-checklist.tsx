'use client';
import { useState } from 'react';
import { ChevronRight, ClipboardList } from 'lucide-react';
import { Alert, Button, Card, Field, Input, Modal, Textarea } from './components';
import { useAction, useApi, useAuth, useToast } from './api';

type Task = {status:string;evidence?:string;assignee?:string};
type Message = {id:string;direction:string;sender:string|null;recipient:string|null;subject:string;body:string;status:string;created_at:string};
type View = {entity:string;key:string;case:{provider_reference:string|null;tasks:Record<string,Task>;inbox_address:string|null;inbox_enabled:boolean;office_copy_email?:string|null}|null;
 inboxOnly:boolean;canManageMembers:boolean;canDraft:boolean;members:{email:string;access:string}[];agencySigned:boolean;keys:string[];states:string[];messages:Message[];portals:{veriflow:string|null;click2pay:string|null};transportReady:boolean;reviewReady:boolean;livePayments:boolean};
const title=(s:string)=>s.toLowerCase().replaceAll('_',' ').replace(/^./,c=>c.toUpperCase());

export function PartnerChecklist({entityKey,office=false}:{entityKey:string;office?:boolean}) {
 const path='/partner-compliance/'+entityKey;
 const data=useApi(c=>c.request<View>('GET',path),[path]);
 if(data.error) return <Alert tone="red">{data.error}</Alert>;
 if(!data.data) return null;
 return <Checklist key={path} view={data.data} path={path} office={office} reload={()=>void data.reload()}/>;
}
function Checklist({view:v,path,office,reload}:{view:View;path:string;office:boolean;reload:()=>void}) {
 const {client,me}=useAuth();
 const toast=useToast();
 const canForward=office&&!!me?.roles.some(r=>r==='ADMIN'||r==='SUPER_ADMIN')&&v.key!=='PLATFORM';
 const forwards=useApi(c=>canForward?c.request<{email:string|null;records:{message_id:string;rule_id:string|null;active:boolean|null;status:string|null}[]}>('GET',path+'/forwarding'):Promise.resolve(null),[path,canForward]);
 const [forwardId,setForwardId]=useState<string|null>(null),[future,setFuture]=useState(false),[confirmed,setConfirmed]=useState(false);
 const forward=useAction(async()=>{
  if(!forwardId)return;
  const result=await client.request<{accepted:boolean;alreadyAttempted?:boolean}>('POST',path+'/messages/'+forwardId+'/forward',{confirmed:true,future});
  toast(result.accepted?'Forward accepted for delivery.':'Delivery unconfirmed. Review the record.',result.accepted?'ok':'err');
  setForwardId(null);setConfirmed(false);setFuture(false);await forwards.reload();reload();
 });
 const revokeForward=useAction(async(id:string)=>{
  await client.request('POST',path+'/forwarding/'+id+'/revoke',{});
  toast('Automatic forwarding stopped.');await forwards.reload();
 });
 const [memberEmail,setMemberEmail]=useState(''),[memberAccess,setMemberAccess]=useState('VIEWER');
 const [editor,setEditor]=useState<{key?:string}|null>(null);
 const [handoffTask,setHandoffTask]=useState(''),[handoffUrl,setHandoffUrl]=useState('');
 const [personName,setPersonName]=useState(''),[personEmail,setPersonEmail]=useState(''),[personRole,setPersonRole]=useState('DIRECTOR');
 const [reviewId,setReviewId]=useState<string|null>(null),[summary,setSummary]=useState(''),[verified,setVerified]=useState(false);
 const [preview,setPreview]=useState('');
 const [reading,setReading]=useState<{subject:string;body:string;held:boolean;links?:string[];privateMessage?:boolean}|null>(null);
 const readMail=useAction(async(id:string)=>{
  const mail=await client.request<{subject:string;body:string;held:boolean;links?:string[];privateMessage?:boolean}>('GET',path+'/messages/'+id+'/read');
  setReading(mail);
 });
 const inspect=useAction(async(id:string)=>{
  const result=await client.request<{held:boolean;preview:string}>('GET',path+'/messages/'+id+'/preview');
  setReviewId(id);setPreview(result.preview);setSummary('');setVerified(false);
 });
 const [opt,setOpt]=useState(''),[accept,setAccept]=useState('');
 const [officeCopy,setOfficeCopy]=useState(v.case?.office_copy_email??'');
 const [to,setTo]=useState(''),[subject,setSubject]=useState(''),[body,setBody]=useState(''),[reply,setReply]=useState<string|undefined>();
 const action=useAction(async(method:'POST'|'PUT',suffix:string,payload:unknown)=>{
  await client.request(method,path+suffix,payload); reload(); return true;
 });
 const download=useAction(async(format:'pdf'|'docx')=>{
  const blob=await client.blob(path+'/cover/'+format);
  const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='provider-cover.'+format;a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);
 });
 const run=(method:'POST'|'PUT',suffix:string,payload:unknown)=>action.run(method,suffix,payload);
 const review=useAction(async(id:string)=>{
  const result=await client.request<{saved:boolean;copy:string}>('POST',path+'/messages/'+id+'/review',{summary,verified});
  if(result.copy==='DELIVERY_UNCONFIRMED'||result.copy==='UNAVAILABLE') toast('Summary saved. Email copy was not confirmed.','err');
  else if(result.copy==='ACCEPTED_BY_PROVIDER') toast('Summary saved and copy sent for delivery.');
  else toast('Summary saved.');
  reload(); return result;
 });
 const retryCopy=useAction(async(id:string)=>{
  const result=await client.request<{status:string}>('POST',path+'/messages/'+id+'/copy',{});
  toast(result.status==='ACCEPTED_BY_PROVIDER'?'Copy accepted for delivery.':'Copy could not be confirmed.',result.status==='ACCEPTED_BY_PROVIDER'?'ok':'err');
 });
 return <Card className="space-y-4">
  <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold">{v.inboxOnly?"Partner inbox":"Partner compliance"} - {v.entity}</h2>
   {!v.inboxOnly&&<span className="rounded-full bg-amber-100 px-3 py-1 text-xs text-amber-950">{v.reviewReady?'Ready for live review':'In progress'} · Live payments off</span>}</div>
  {!v.inboxOnly&&<>
   <ComplianceOverview view={v} office={office} onEdit={key=>setEditor({key})}/>
   <Modal open={!!editor} title="Update compliance" onClose={()=>setEditor(null)}>
    {editor&&<ComplianceEditor key={editor.key??'choose'} view={v} initialKey={editor.key}
      onSave={async(method,suffix,payload)=>{const result=await run(method,suffix,payload);if(result&&suffix==='/task'){toast('Check updated.');setEditor(null);}return !!result;}}
      error={action.error} loading={action.loading} onCancel={()=>setEditor(null)}/>}
   </Modal>
   <details className="rounded-xl border border-line p-3">
    <summary className="cursor-pointer text-sm font-semibold">Documents and provider links</summary>
    <div className="mt-3 flex flex-wrap gap-2">
     {v.portals.veriflow&&<a className="font-semibold text-brand-purple underline" href={v.portals.veriflow} target="_blank" rel="noreferrer">Open VeriFlow</a>}
     {v.portals.click2pay&&<a className="font-semibold text-brand-purple underline" href={v.portals.click2pay} target="_blank" rel="noreferrer">Open Click2Pay sandbox</a>}
     <Button size="sm" variant="secondary" onClick={()=>download.run('pdf')}>PDF cover</Button>
     <Button size="sm" variant="secondary" onClick={()=>download.run('docx')}>Word cover</Button>
    </div>
    {download.error&&<Alert tone="red">{download.error}</Alert>}
   </details>
  </>}
  {office&&<details className="rounded-xl border border-line p-3"><summary className="cursor-pointer font-semibold">People and private verification</summary>
   <div className="mt-3 space-y-3">
    <details className="rounded-lg border p-2"><summary className="cursor-pointer font-semibold">Assign personal verification</summary>
     <div className="mt-2 space-y-2">
      <Field label="Name"><Input value={personName} onChange={e=>setPersonName(e.target.value)}/></Field>
      <Field label="Registered account email"><Input type="email" value={personEmail} onChange={e=>setPersonEmail(e.target.value)}/></Field>
      <Field label="Role"><select className="w-full rounded-lg border p-2" value={personRole} onChange={e=>setPersonRole(e.target.value)}>
       {['PRIMARY_CONTACT','DIRECTOR','OTHER'].map(r=><option key={r} value={r}>{title(r)}</option>)}</select></Field>
      <Button size="sm" disabled={!v.case?.provider_reference||!personName||!personEmail} onClick={()=>run('POST','/people',{name:personName,email:personEmail,role:personRole})}>Assign and notify</Button>
     </div></details>
    <details className="rounded-lg border p-2"><summary className="cursor-pointer font-semibold">Send private verification link</summary>
     <div className="mt-2 space-y-2">
      <Field label="Named person"><select className="w-full rounded-lg border p-2" value={handoffTask} onChange={e=>setHandoffTask(e.target.value)}>
       <option value="">Select person</option>{v.keys.filter(k=>k.startsWith('PERSON_')).map(k=><option key={k} value={k}>{v.case?.tasks[k]?.assignee??'Named person'}</option>)}</select></Field>
      <Field label="Provider-issued link"><Input type="password" autoComplete="off" value={handoffUrl} onChange={e=>setHandoffUrl(e.target.value)}/></Field>
      <Button size="sm" disabled={!handoffTask||!handoffUrl} onClick={async()=>{if(await run('POST','/handoffs',{taskKey:handoffTask,url:handoffUrl})){setHandoffUrl('');setHandoffTask('');}}}>Send privately</Button>
     </div></details>

   </div></details>}
  <details className="rounded-xl border border-line p-3"><summary className="cursor-pointer font-semibold">Partner inbox</summary>
   <div className="mt-3 space-y-3">
    <p className="text-sm">{v.case?.inbox_address || 'Address assigned when enabled'} · {v.case?.inbox_enabled?'Active':'Not enabled'}</p>
    {office&&v.key!=='PLATFORM'&&<><Field label="XTRA-CASH copy email"><Input type="email" value={officeCopy} onChange={e=>setOfficeCopy(e.target.value)}/></Field><Button size="sm" variant="secondary" disabled={!officeCopy} onClick={()=>run('POST','/office-copy',{email:officeCopy})}>Save copy address</Button><p className="text-xs text-muted">Copies contain approved outgoing messages and reviewed summaries.</p></>}
    <p className="text-xs text-muted">XTRA-CASH can review correspondence in the back office. Private verification codes and personal documents stay in the provider’s secure process.</p>
    {office&&v.key!=='PLATFORM'&&(!v.case?.inbox_enabled?<><p className="text-xs text-muted">{v.transportReady?'Record lender opt-in. Provider acceptance can be recorded when confirmed.':'Mail transport and domain verification are required.'}</p>
     <Field label="Lender opt-in reference"><Input value={opt} onChange={e=>setOpt(e.target.value)}/></Field>
     <Field label="Provider acceptance reference (optional)"><Input value={accept} onChange={e=>setAccept(e.target.value)}/></Field>
     <Button size="sm" disabled={!v.transportReady||opt.length<3} onClick={()=>run('POST','/inbox/enable',{optInReference:opt,...(accept?{providerAcceptanceReference:accept}:{})})}>Enable inbox</Button></>:
     <Button size="sm" variant="secondary" onClick={()=>run('POST','/inbox/disable',{})}>Disable inbox</Button>)}
    {v.messages.map(m=><div key={m.id} className="rounded-lg bg-surface p-2 text-sm"><b>{m.subject}</b><p>{title(m.status)} · {m.sender??m.recipient}</p>
     {m.body&&<p className="whitespace-pre-wrap">{m.body}</p>}
     {m.direction==='DRAFT'&&m.status==='PENDING_REVIEW'&&office&&<Button size="sm" onClick={()=>{if(window.confirm('Approve and send this draft to '+m.recipient+'?'))run('POST','/drafts/'+m.id+'/send',{});}}>Approve and send</Button>}
     {m.direction==='INBOUND'&&v.case?.inbox_enabled&&<Button size="sm" variant="secondary" loading={readMail.loading} onClick={()=>void readMail.run(m.id)}>Read email</Button>}
     {m.direction==='INBOUND'&&canForward&&v.case?.inbox_enabled&&(()=>{
       const record=forwards.data?.records.find(r=>r.message_id===m.id);
       return <div className="flex flex-wrap gap-2">
        {!record&&<Button size="sm" variant="secondary" onClick={()=>{setForwardId(m.id);setFuture(false);setConfirmed(false);}}>Forward to lender</Button>}
        {record?.status&&<span className="text-xs text-muted">Forward: {title(record.status)}</span>}
        {record?.rule_id&&record.active&&<Button size="sm" variant="secondary" loading={revokeForward.loading} onClick={()=>void revokeForward.run(record.rule_id!)}>Stop auto-forward</Button>}
        {record?.status==='ACCEPTED_BY_PROVIDER'&&!record.active&&<Button size="sm" variant="secondary" onClick={()=>{setForwardId(m.id);setFuture(true);setConfirmed(false);}}>Authorize future replies</Button>}
        {record&&!record.active&&!record.status&&<Button size="sm" variant="secondary" onClick={()=>{setForwardId(m.id);setFuture(false);setConfirmed(false);}}>Authorize forwarding</Button>}
       </div>;
     })()}
     {m.direction==='INBOUND'&&m.status==='QUARANTINED'&&office&&<Button size="sm" variant="secondary" loading={inspect.loading} onClick={()=>inspect.run(m.id)}>Review message</Button>}
     {m.direction==='INBOUND'&&m.status==='REVIEWED'&&<Button size="sm" variant="secondary" onClick={()=>{setReply(m.id);setTo(m.sender??'');setSubject('Re: provider correspondence');}}>Draft reply</Button>}
     {m.direction==='INBOUND'&&m.status==='REVIEWED'&&office&&<Button size="sm" variant="secondary" loading={retryCopy.loading} onClick={()=>void retryCopy.run(m.id)}>Send configured summary copy</Button>}
    </div>)}
    {reading&&<div role="dialog" aria-label="Email" className="space-y-2 rounded-lg border border-line bg-surface p-3">
     <div className="flex items-center justify-between gap-2"><b>{reading.subject}</b><Button size="sm" variant="secondary" onClick={()=>setReading(null)}>Close</Button></div>
     <p className="max-h-96 overflow-auto whitespace-pre-wrap break-words text-sm">{reading.held?'This message contains private verification information. Open it privately with the provider.':reading.body}</p>
     {reading.links?.map((link,i)=><a key={link} href={link} target="_blank" rel="noopener noreferrer" className="inline-block rounded-xl bg-violet-700 px-4 py-2 text-sm font-semibold text-white">Open provider link {reading.links!.length>1?i+1:''}</a>)}
    </div>}
    <Modal open={!!forwardId} title="Authorize email forwarding" onClose={()=>{if(!forward.loading)setForwardId(null);}}>
     <div className="space-y-3">
      <p className="text-sm">Forward the message text to the lender’s profile email, {forwards.data?.email??'unavailable'}.</p>
      <p className="text-xs text-muted">Private verification messages and attachments are excluded.</p>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={future} onChange={e=>setFuture(e.target.checked)}/>Automatically forward future replies in this thread from the same approved provider.</label>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>I authorize this forwarding.</label>
      {forward.error&&<Alert tone="red">{forward.error}</Alert>}
      <Button disabled={!confirmed||!forwards.data?.email} loading={forward.loading} onClick={()=>void forward.run()}>Authorize & forward</Button>
     </div>
    </Modal>
    {revokeForward.error&&<Alert tone="red">{revokeForward.error}</Alert>}
    {readMail.error&&<Alert tone="red">{readMail.error}</Alert>}
    {office&&reviewId&&<div className="space-y-2 rounded-lg border p-3">
      <p className="max-h-60 overflow-auto whitespace-pre-wrap text-sm">{preview}</p>
      <Field label="Shareable summary"><Textarea value={summary} onChange={e=>setSummary(e.target.value)}/></Field>
      <label className="flex gap-2 text-sm"><input type="checkbox" checked={verified} onChange={e=>setVerified(e.target.checked)}/>I verified the sender and removed personal links, codes and sensitive data.</label>
      <Button size="sm" loading={review.loading} disabled={!verified||summary.length<10} onClick={async()=>{const result=await review.run(reviewId);if(result){setReviewId(null);setPreview('');}}}>Publish summary</Button>
      <Button size="sm" variant="secondary" onClick={()=>{setReviewId(null);setPreview('');}}>Close</Button>
    </div>}
    {v.canManageMembers&&<details className="rounded-lg border p-2"><summary className="cursor-pointer font-semibold">Manage staff access</summary>
     <div className="mt-2 space-y-2">
      {v.members.map(m=><div key={m.email} className="flex items-center justify-between gap-2 text-sm"><span>{m.email} · {title(m.access)}</span>
       <Button size="sm" variant="secondary" onClick={()=>run('POST','/members/revoke',{email:m.email,access:m.access})}>Revoke</Button></div>)}
      <Field label="Registered staff email"><Input type="email" value={memberEmail} onChange={e=>setMemberEmail(e.target.value)}/></Field>
      <Field label="Access"><select className="w-full rounded-lg border p-2" value={memberAccess} onChange={e=>setMemberAccess(e.target.value)}>
       <option value="VIEWER">View only</option><option value="EDITOR">View and draft</option></select></Field>
      <Button size="sm" disabled={!memberEmail} onClick={()=>run('POST','/members',{email:memberEmail,access:memberAccess})}>Grant access</Button>
     </div></details>}
    {v.case?.inbox_enabled&&v.canDraft&&<><Field label="Provider recipient"><Input value={to} onChange={e=>setTo(e.target.value)}/></Field>
     <Field label="Subject"><Input value={subject} onChange={e=>setSubject(e.target.value)}/></Field>
     <div className="flex flex-wrap gap-2">
      <Button size="sm" variant="secondary" onClick={()=>setBody('Thank you for your update. We will review the outstanding items and respond with the next steps.')}>Acknowledge</Button>
      <Button size="sm" variant="secondary" onClick={()=>setBody('Please confirm the outstanding requirements for this company case and the next steps.')}>Request next steps</Button>
     </div>
     <Field label="Draft (no links or codes)"><Textarea value={body} onChange={e=>setBody(e.target.value)}/></Field>
     <Button size="sm" onClick={()=>run('POST','/drafts',{to,subject,body,...(reply?{replyToId:reply}:{})})}>Save for review</Button></>}
   </div></details>
  {inspect.error&&<Alert tone="red">{inspect.error}</Alert>}
  {review.error&&<Alert tone="red">{review.error}</Alert>}
  {retryCopy.error&&<Alert tone="red">{retryCopy.error}</Alert>}
  {action.error&&<Alert tone="red">{action.error}</Alert>}
 </Card>;
}

const checkNames:Record<string,string>={
 COMPANY_INTAKE:'Company application',PROVISIONAL_APPROVAL:'Provisional approval',
 PRIMARY_CONTACT_CHECK:'Primary contact verification',DIRECTOR_CHECK:'Director verification',
 NCR_PROOF:'NCR proof',STEP3_ISSUED:'Step 3 issued',STEP3_SIGNED:'Step 3 signed',
 STEP3_RETURNED:'Step 3 returned',STEP3_ACCEPTED:'Step 3 accepted',SANDBOX_FORM:'Sandbox form',
 SANDBOX_API_ACCESS:'Sandbox API access',SANDBOX_TESTS:'Sandbox tests',
 ENTITY_ROLES_CONFIRMED:'Entity roles',LENDER_ACCOUNT_APPROVED:'Lender account',
 PAYMENT_SERVICES_APPROVED:'Payment services',OPERATOR_REVIEW:'Final review'
};
const statusNames:Record<string,string>={NOT_STARTED:'Not started',REQUESTED:'Requested',SUBMITTED:'Submitted',
 CONFIRMED:'Confirmed',DECLINED:'Declined',NOT_REQUIRED:'Not required'};
const checkName=(key:string,v:View)=>key.startsWith('PERSON_') ? (v.case?.tasks[key]?.assignee??'Named person') : (checkNames[key]??title(key));
const finished=(v:View,key:string)=>['CONFIRMED','NOT_REQUIRED'].includes(v.case?.tasks[key]?.status??'');

function ComplianceOverview({view:v,office,onEdit}:{view:View;office:boolean;onEdit:(key?:string)=>void}) {
 const done=v.keys.filter(k=>finished(v,k)).length;
 const next=v.keys.find(k=>!finished(v,k));
 return <div className="space-y-3">
  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface p-3">
   <div><p className="text-xs text-muted">Checks completed</p><p className="text-lg font-bold">{done} / {v.keys.length}</p></div>
   <div className="text-right"><p className="text-xs text-muted">Company case</p><p className="text-sm font-semibold">{v.case?.provider_reference??'Not assigned'}</p></div>
   <div className="h-1.5 w-full overflow-hidden rounded-full bg-line"><div className="h-full rounded-full bg-brand-purple" style={{width:(v.keys.length?done/v.keys.length*100:0)+'%'}}/></div>
  </div>
  {v.key!=='PLATFORM'&&<p className="text-xs text-muted">Agency agreement · {v.agencySigned?'Signed by both parties':'Awaiting signatures'}</p>}
  {next&&<div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line p-3">
   <div><p className="text-xs text-muted">Next outstanding check</p><p className="font-semibold">{checkName(next,v)}</p></div>
   {office&&<Button size="sm" onClick={()=>onEdit(next)}>Update</Button>}
  </div>}
  {office&&<Button variant="secondary" size="sm" onClick={()=>onEdit()}><ClipboardList size={16}/> {v.case?.provider_reference?'Update a check':'Set up company case'}</Button>}
  <details className="rounded-xl border border-line p-3">
   <summary className="cursor-pointer text-sm font-semibold">View all checks</summary>
   <div className="mt-2 divide-y divide-line">{v.keys.map(k=>{
    const row=<><span className="min-w-0 flex-1 text-left text-sm font-medium">{checkName(k,v)}</span>
     <span className={'rounded-full px-2 py-1 text-xs '+(finished(v,k)?'bg-green-100 text-green-800':'bg-surface text-muted')}>{statusNames[v.case?.tasks[k]?.status??'NOT_STARTED']??'Not started'}</span>
     {office&&<ChevronRight size={15} className="text-muted"/>}</>;
    return office?<button type="button" key={k} className="flex w-full items-center gap-2 py-2" onClick={()=>onEdit(k)}>{row}</button>
     :<div key={k} className="flex items-center gap-2 py-2">{row}</div>;
   })}</div>
  </details>
 </div>;
}

function ComplianceEditor({view:v,initialKey,onSave,onCancel,error,loading}:{
 view:View;initialKey?:string;onSave:(method:'POST'|'PUT',suffix:string,payload:unknown)=>Promise<boolean>;
 onCancel:()=>void;error:string|null;loading:boolean;
}) {
 const [caseRef,setCaseRef]=useState(v.case?.provider_reference??'');
 const [step,setStep]=useState<'case'|'check'|'status'|'evidence'|'review'>(!v.case?.provider_reference?'case':initialKey?'status':'check');
 const [key,setKey]=useState(initialKey??'');
 const [status,setStatus]=useState(initialKey?v.case?.tasks[initialKey]?.status??'REQUESTED':'REQUESTED');
 const [evidence,setEvidence]=useState(initialKey?v.case?.tasks[initialKey]?.evidence??'':'');
 const needsEvidence=status!=='NOT_STARTED';
 function choose(k:string){setKey(k);setStatus(v.case?.tasks[k]?.status??'REQUESTED');setEvidence(v.case?.tasks[k]?.evidence??'');}
 const available=v.states.filter(s=>s!=='NOT_REQUIRED'||['DIRECTOR_CHECK','NCR_PROOF'].includes(key));
 const steps=['case','check','status','evidence','review'];
 const back=()=>{if(step==='review')setStep(needsEvidence?'evidence':'status');
  else if(step==='evidence')setStep('status');else if(step==='status')setStep('check');
  else if(step==='check'&&!v.case?.provider_reference)setStep('case');else onCancel();};
 async function next(){
  if(step==='case'){
   if(await onSave('PUT','/reference',{reference:caseRef.trim()}))setStep('check');
  } else if(step==='check')setStep('status');
  else if(step==='status')setStep(needsEvidence?'evidence':'review');
  else if(step==='evidence')setStep('review');
  else if(step==='review')await onSave('PUT','/task',{key,status,...(needsEvidence?{evidence:evidence.trim()}:{})});
 }
 const validRef=(value:string)=>/^[a-zA-Z0-9 ._:/-]{3,150}$/.test(value.trim());
 const valid=step==='case'?validRef(caseRef):step==='check'?!!key:step==='evidence'?validRef(evidence):true;
 return <div className="space-y-4">
  <p className="text-xs text-muted">{v.entity} · {step==='case'?'Company case':step==='review'?'Review': 'Step '+(steps.indexOf(step)+(v.case?.provider_reference?0:1))}</p>
  {step==='case'&&<Field label="What is the provider case reference?" hint="Use the non-sensitive reference for this company."><Input value={caseRef} onChange={e=>setCaseRef(e.target.value)} placeholder="Case reference"/></Field>}
  {step==='check'&&<Field label="Which check would you like to update?">
   <select className="w-full rounded-xl border border-line bg-white p-3" value={key} onChange={e=>choose(e.target.value)}>
    <option value="">Select a check</option>{v.keys.map(k=><option key={k} value={k}>{checkName(k,v)}</option>)}
   </select></Field>}
  {step==='status'&&<><p className="text-sm text-muted">{checkName(key,v)}</p><p className="font-semibold">What is its status?</p>
   <div className="space-y-2">{available.map(s=><label key={s} className="flex cursor-pointer items-center gap-3 rounded-xl border border-line p-3 text-sm">
    <input type="radio" name="check-status" checked={status===s} onChange={()=>setStatus(s)}/>{statusNames[s]??title(s)}</label>)}</div></>}
  {step==='evidence'&&<Field label="What is the evidence reference?" hint="Use a non-sensitive confirmation reference."><Input value={evidence} onChange={e=>setEvidence(e.target.value)} placeholder="Evidence reference"/></Field>}
  {step==='review'&&<div className="rounded-xl bg-surface p-3"><p className="mb-2 font-semibold">Review update</p>
   <p className="text-sm">{checkName(key,v)} · {statusNames[status]??title(status)}</p>
   {needsEvidence&&<p className="mt-1 break-words text-sm text-muted">Reference · {evidence}</p>}</div>}
  {error&&<Alert tone="red">{error}</Alert>}
  <div className="flex justify-between gap-2"><Button variant="secondary" onClick={back}>{step==='case'?'Cancel':'Back'}</Button>
   <Button disabled={!valid} loading={loading} onClick={()=>void next()}>{step==='review'?'Save update':'Next'}</Button></div>
 </div>;
}
