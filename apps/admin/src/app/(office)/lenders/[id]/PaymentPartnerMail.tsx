'use client';
import {useEffect,useRef,useState} from 'react';
import {Alert,Badge,Button,Card,Field,Input,Loading,Modal,Textarea,useAction,useApi,useAuth,useToast} from '@xtra/ui';

export type MailRef={kind:'ACCREDITATION'|'AGREEMENT'|'LEGAL_ACCEPTANCE'|'AGENCY';id:string};
type Doc=MailRef&{name:string;version:string;type:string;status:string;restricted?:string;processes?:{case_id:string;process_key:string;partner_name:string}[]};
type Case={id:string;partner_name:string;reference:string;lender_email:string;sender:string;sender_name:string;inbox_enabled:boolean;suggested_name:string;suggested_email:string;contacts:{id:string;name:string;email:string}[]};
type Message={id:string;case_id:string;purpose:string;subject:string;body:string;contact_id:string;cc_contact_ids:string[];document_refs:MailRef[];revision:number;reply_to_id:string|null;thread_id:string;status:string;direction:string;partner_name:string;case_reference:string;process_key:string;review_snapshot:any;provider_email_id:string|null;internet_message_id:string|null;created_at:string;sent_at:string|null};
type Edit={process:string;id?:string;caseId:string;purpose:string;subject:string;body:string;contactId:string;ccIds:string[];refs:MailRef[];replyToId?:string;revision?:number};
const refKey=(r:MailRef)=>r.kind+':'+r.id;
export function PaymentPartnerMail({lenderId,lenderName,selected=[],openSignal=0,onDrafted,caseFilter}:{caseFilter?:string;lenderId:string;lenderName:string;selected?:MailRef[];openSignal?:number;onDrafted?:()=>void}){
 const {client}=useAuth(),toast=useToast();
 const base='/admin/lenders/'+lenderId+'/payment-partner-mail';
 const cases=useApi(c=>c.request<Case[]>('GET',base+'/options'),[base]);
 const files=useApi(c=>c.request<Doc[]>('GET',base+'/documents'),[base]);
 const history=useApi(c=>c.request<Message[]>('GET',base),[base]);
 const [edit,setEdit]=useState<Edit|null>(null),[review,setReview]=useState<any>(null),[view,setView]=useState<Message|null>(null);
 const [verify,setVerify]=useState(false),[contactName,setContactName]=useState(''),[email,setEmail]=useState(''),[verified,setVerified]=useState(false);
 const [tab,setTab]=useState<'ALL'|'DRAFT'|'SENT'|'RECEIVED'>('ALL');
 const [organise,setOrganise]=useState(false),[docCase,setDocCase]=useState(caseFilter||''),[docProcess,setDocProcess]=useState('ONBOARDING_INTAKE'),[docRefs,setDocRefs]=useState<MailRef[]>([]);
 const [processFilter,setProcessFilter]=useState('');
 const categorise=useAction(async()=>{await client.request('POST',base+'/documents/categorise',{caseId:docCase,process:docProcess,refs:docRefs});await files.reload();setOrganise(false);setDocRefs([]);toast('Documents linked to the partner and process.');});
 const busy=useRef(false),signal=useRef(0);
 const ctx=cases.data?.find(c=>c.id===edit?.caseId);
 const contact=ctx?.contacts.find(c=>c.id===edit?.contactId);
 const change=(p:Partial<Edit>)=>{if(edit){setEdit({...edit,...p});setReview(null);}};
 function start(refs:MailRef[]=[],target?:string){
  const c=cases.data?.find(c=>c.id===(target||caseFilter))||cases.data?.[0];
  setEdit({process:'ONBOARDING_INTAKE',caseId:c?.id??'',purpose:refs.length?'Share onboarding documents':'',subject:'',body:'',contactId:c?.contacts[0]?.id??'',ccIds:[],refs});
  setReview(null);send.setError(null);save.setError(null);prepare.setError(null);
 }
 useEffect(()=>{
  if(openSignal&&openSignal!==signal.current&&cases.data){signal.current=openSignal;start(selected);}
 },[openSignal,cases.data]);
 useEffect(()=>{
  const receive=(e:Event)=>{const d=(e as CustomEvent).detail;if(d?.lenderId===lenderId&&(!caseFilter||d.caseId===caseFilter))start(d.refs??[],d.caseId);};
  window.addEventListener('xtra-partner-mail-draft',receive);
  return ()=>window.removeEventListener('xtra-partner-mail-draft',receive);
 },[cases.data,lenderId,caseFilter]);
 async function persist(){
  if(!edit)throw Error('Open a draft.');
  const {id,...payload}=edit;
  const result=await client.request<Message>(id?'PUT':'POST',base+'/drafts'+(id?'/'+id:''),payload);
  setEdit({...edit,id:result.id,revision:result.revision});
  onDrafted?.();void history.reload();return result;
 }
 const save=useAction(async()=>{await persist();toast('Draft saved. Nothing was sent.');});
 const prepare=useAction(async()=>{
  const result=await persist();
  const ready=await client.request<any>('POST',base+'/'+result.id+'/review',{revision:result.revision});
  setReview(ready);
 });
 const send=useAction(async()=>{
  if(!review||busy.current)return;
  busy.current=true;
  try{
   const result=await client.request<{status:string}>('POST',base+'/'+review.id+'/send',{revision:review.revision,digest:review.digest,confirmed:true});
   toast(['ACCEPTED','DELIVERED'].includes(result.status)?'Email accepted for delivery.':result.status==='DELIVERY_UNCONFIRMED'?'Delivery is unconfirmed. Check history before taking further action.':'Message status: '+result.status);
   setEdit(null);setReview(null);await history.reload();
  }finally{busy.current=false;}
 });
 const sync=useAction(async()=>{await client.request('POST',base+'/sync',{});await history.reload();toast('Correspondence refreshed.');});
 const verifyContact=useAction(async()=>{
  await client.request('POST',base+'/contacts',{caseId:edit?.caseId,name:contactName,email,verified});
  await cases.reload();setVerify(false);setVerified(false);toast('Verified contact added to this case.');
 });
 const [filter,setFilter]=useState('');
 const list=(history.data??[]).filter(m=>(!caseFilter||m.case_id===caseFilter)&&(tab==='ALL'||tab==='DRAFT'&&m.status==='DRAFT'||tab==='SENT'&&m.direction==='OUTBOUND'&&m.status!=='DRAFT'||tab==='RECEIVED'&&m.direction==='INBOUND')&&(!filter||(m.subject+' '+m.partner_name).toLowerCase().includes(filter.toLowerCase())));
 function suggest(){
  if(!edit||!ctx)return;
  const names=edit.refs.map(r=>files.data?.find(d=>refKey(d)===refKey(r))?.name).filter(Boolean);
  change({subject:((edit.replyToId?'Re: ':'')+(edit.purpose||'Partner correspondence')+' — '+lenderName+' — '+ctx.reference).slice(0,200),
   body:['Hello '+(contact?.name||ctx.partner_name)+',','',edit.purpose||'Please review our correspondence for the recorded lender case.',
    ...(names.length?['','Attached files',...names.map(n=>'- '+n)]:[]),'','Please let us know if anything further is required.','',ctx.sender_name,lenderName,ctx.sender].join('\n')});
 }
 function resume(m:Message){
  setEdit({process:m.process_key||'OTHER',id:m.id,revision:m.revision,caseId:m.case_id,purpose:m.purpose,subject:m.subject,body:m.body,contactId:m.contact_id,ccIds:m.cc_contact_ids,refs:m.document_refs,replyToId:m.reply_to_id??undefined});
  setReview(null);setView(null);save.setError(null);prepare.setError(null);
 }
 function reply(m:Message){
  const c=cases.data?.find(c=>c.id===m.case_id);
  const target=c?.contacts.find(c=>m.direction==='INBOUND'?m.review_snapshot?.from===c.email:m.review_snapshot?.to===c.email);
  setEdit({process:m.process_key||'OTHER',caseId:m.case_id,purpose:'Reply to partner',subject:/^re:/i.test(m.subject)?m.subject:'Re: '+m.subject,body:'',contactId:target?.id??c?.contacts[0]?.id??'',ccIds:[],refs:[],replyToId:m.id});
  setView(null);setReview(null);prepare.setError(null);
 }
 const selectedDocs=edit?.refs.map(r=>files.data?.find(d=>refKey(d)===refKey(r)));
 const blocked=selectedDocs?.some(d=>!d||d.restricted);
 const canSave=!!ctx&&!!edit?.contactId&&!!edit?.subject.trim()&&!!edit?.body.trim()&&!!edit?.purpose.trim()&&!blocked;
 const error=save.error||prepare.error||send.error;
 function close(){if(!busy.current&&(!edit?.body||window.confirm('Close this editor? Only saved changes will be kept.'))){setEdit(null);setReview(null);}}
 return <Card id="partner-correspondence" className="space-y-4">
  <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-bold">Payment Partner Correspondence</h2><p className="text-xs text-muted">Drafts, messages and replies for {lenderName}</p></div><div className="flex gap-2"><Button size="sm" onClick={()=>start()}>New email</Button><Button size="sm" variant="secondary" loading={sync.loading} onClick={()=>void sync.run()}>Refresh mail</Button></div></div>
  {(cases.error||files.error||history.error||sync.error)&&<Alert tone="red">{cases.error||files.error||history.error||sync.error}</Alert>}
  <div className="flex flex-wrap gap-2" role="tablist">{(['ALL','DRAFT','SENT','RECEIVED'] as const).map(v=><button key={v} role="tab" aria-selected={tab===v} className={'min-h-10 rounded-full px-4 text-sm '+(v===tab?'bg-violet-700 text-white':'bg-violet-50 text-violet-900')} onClick={()=>setTab(v)}>{v==='ALL'?'All':v==='DRAFT'?'Drafts':v==='SENT'?'Sent':'Replies'}</button>)}</div>
  <Input aria-label="Search correspondence" placeholder="Search messages or partners" value={filter} onChange={e=>setFilter(e.target.value)}/>
  <details className="rounded-xl border border-line p-3"><summary className="cursor-pointer text-sm font-semibold">Documents by partner and process</summary>
   <div className="space-y-3 pt-3"><div className="flex flex-wrap items-center gap-2"><select aria-label="Filter document process" className="min-h-10 rounded-lg border border-line p-2 text-sm" value={processFilter} onChange={e=>setProcessFilter(e.target.value)}><option value="">All processes</option>{['ONBOARDING_INTAKE','AGENCY','PROVIDER_AGREEMENTS','KYC','SANDBOX','OPERATIONS','OTHER'].map(p=><option key={p} value={p}>{p.replaceAll('_',' ')}</option>)}</select><Button size="sm" variant="secondary" onClick={()=>{setDocCase(caseFilter||cases.data?.[0]?.id||'');setOrganise(true);}}>Categorise files</Button></div>
    {files.data?.filter(d=>d.processes?.some(p=>(!caseFilter||p.case_id===caseFilter)&&(!processFilter||p.process_key===processFilter))).map(d=><div key={refKey(d)} className="min-w-0 rounded-lg bg-violet-50 p-3"><p className="truncate text-sm font-semibold">{d.name}</p><p className="text-xs text-muted">v{d.version} · {d.processes?.filter(p=>(!caseFilter||p.case_id===caseFilter)&&(!processFilter||p.process_key===processFilter)).map(p=>p.partner_name+' · '+p.process_key.replaceAll('_',' ')).join(' / ')}</p></div>)}
   </div>
  </details>
  {history.loading&&!history.data?<Loading/>:!list.length?<p className="text-sm text-muted">No correspondence in this view.</p>:<div className="divide-y divide-line">{list.map(m=><div key={m.id} className="flex items-center gap-3 py-3">
   <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{m.subject}</p><p className="truncate text-xs text-muted">{m.partner_name} · {m.process_key.replaceAll('_',' ')} · {new Date(m.created_at).toLocaleDateString('en-ZA')} · {m.status.replaceAll('_',' ')}</p></div>
   <Button size="sm" variant="secondary" onClick={()=>m.status==='DRAFT'?resume(m):setView(m)}>{m.status==='DRAFT'?'Resume':'View'}</Button>
  </div>)}</div>}
  <Modal open={!!edit} title={review?'Review email':'Draft email to payment partner'} onClose={close}>
   {edit&&!review&&<div className="space-y-4">
    <p className="text-sm font-semibold">{lenderName}</p>
    <Field label="Payment partner case"><select aria-label="Payment partner case" disabled={!!caseFilter||!!edit.id||!!edit.replyToId} className="w-full rounded-xl border border-line p-3" value={edit.caseId} onChange={e=>{const c=cases.data?.find(c=>c.id===e.target.value);change({caseId:e.target.value,contactId:c?.contacts[0]?.id??'',ccIds:[]});}}>
     <option value="">Choose partner…</option>{cases.data?.filter(c=>!caseFilter||c.id===caseFilter).map(c=><option key={c.id} value={c.id}>{c.partner_name} · {c.reference}</option>)}</select></Field>
    {!cases.loading&&!cases.data?.length&&<a href="/service-providers" className="text-sm text-brand-purple underline">Link a payment partner case first</a>}
    {ctx&&<><p className="break-words text-xs text-muted">From {ctx.sender_name} &lt;{ctx.sender}&gt;<br/>Case {ctx.reference}</p>
     {!ctx.inbox_enabled&&<Alert tone="amber">Enable this lender’s partner inbox before sending. You can save a draft.</Alert>}
     <Field label="To · verified case contact"><select aria-label="Verified recipient" className="w-full rounded-xl border border-line p-3" value={edit.contactId} onChange={e=>change({contactId:e.target.value})}><option value="">Choose verified contact…</option>{ctx.contacts.map(c=><option key={c.id} value={c.id}>{c.name} · {c.email}</option>)}</select></Field>
     <button className="text-sm font-semibold text-brand-purple underline" onClick={()=>{setContactName(ctx.suggested_name||'');setEmail(ctx.suggested_email||'');setVerify(true);}}>Add verified contact</button>
     {ctx.lender_email&&<button className="ml-3 text-sm font-semibold text-brand-purple underline" onClick={()=>{setContactName(ctx.sender_name);setEmail(ctx.lender_email);setVerify(true);}}>Add lender contact</button>}
     {!!ctx.contacts.length&&<details className="rounded-xl border border-line p-3"><summary className="text-sm">Cc {edit.ccIds.length? '('+edit.ccIds.length+')':''}</summary><div className="space-y-3 pt-3">{ctx.contacts.filter(c=>c.id!==edit.contactId).map(c=><label key={c.id} className="flex items-start gap-3 text-sm"><input type="checkbox" className="mt-1 h-5 w-5" checked={edit.ccIds.includes(c.id)} onChange={e=>change({ccIds:e.target.checked?[...edit.ccIds,c.id]:edit.ccIds.filter(id=>id!==c.id)})}/>{c.name} · {c.email}</label>)}</div></details>}
    </>}
    <Field label="Onboarding process"><select aria-label="Onboarding process" className="w-full rounded-xl border border-line p-3" value={edit.process} onChange={e=>change({process:e.target.value})}>
     {['ONBOARDING_INTAKE','AGENCY','PROVIDER_AGREEMENTS','KYC','SANDBOX','OPERATIONS','OTHER'].map(v=><option key={v} value={v}>{v.replaceAll('_',' ')}</option>)}</select></Field>
    <Field label="Purpose"><Input aria-label="Email purpose" value={edit.purpose} maxLength={500} onChange={e=>change({purpose:e.target.value})} placeholder="For example, request a review of onboarding documents"/></Field>
    <Button size="sm" variant="secondary" disabled={!ctx||!edit.purpose.trim()} onClick={suggest}>Suggest subject and message</Button>
    <Field label="Subject"><Input aria-label="Email subject" value={edit.subject} maxLength={200} onChange={e=>change({subject:e.target.value})}/></Field>
    <Field label="Message"><Textarea aria-label="Email message" rows={7} value={edit.body} maxLength={12000} onChange={e=>change({body:e.target.value})}/></Field>
    <details open={!!edit.refs.length} className="rounded-xl border border-line p-3"><summary className="cursor-pointer text-sm font-semibold">Attachments ({edit.refs.length})</summary><p className="mt-2 text-xs text-muted">Choose existing lender files. Text-only emails are supported. PDF, PNG or JPEG. 5 MB per file, 15 MB total.</p>
     <div className="max-h-64 space-y-2 overflow-y-auto pt-3">{files.data?.map(f=><label key={refKey(f)} className={'flex items-start gap-3 rounded-lg p-2 text-sm '+(f.restricted?'bg-amber-50':'bg-violet-50')}>
      <input type="checkbox" className="mt-1 h-5 w-5 shrink-0" disabled={!!f.restricted&&!edit.refs.some(r=>refKey(r)===refKey(f))} checked={edit.refs.some(r=>refKey(r)===refKey(f))} onChange={e=>change({refs:e.target.checked?[...edit.refs,{id:f.id,kind:f.kind}]:edit.refs.filter(r=>refKey(r)!==refKey(f))})}/>
      <span className="min-w-0 break-words">{f.name}<span className="block text-xs text-muted">Version {f.version} · {f.status}</span>{f.restricted&&<span className="block text-xs text-amber-800">{f.restricted}</span>}</span>
     </label>)}</div>
    </details>
    {blocked&&<Alert tone="amber">Remove unavailable or restricted documents before saving or reviewing this email.</Alert>}
    {error&&<Alert tone="red">{error}</Alert>}
    <div className="flex flex-wrap justify-end gap-2"><Button variant="secondary" disabled={!canSave||prepare.loading} loading={save.loading} onClick={()=>void save.run()}>Save draft</Button><Button disabled={!canSave||save.loading} loading={prepare.loading} onClick={()=>void prepare.run()}>Review email</Button></div>
   </div>}
   {review&&<div className="space-y-4">
    <p className="text-sm font-bold">{review.context.lender} → {review.context.partner}</p>
    <dl className="space-y-2 break-words text-sm"><div><dt className="font-bold">Case</dt><dd>{review.context.reference}</dd></div><div><dt className="font-bold">From</dt><dd>{review.envelope.from}</dd></div><div><dt className="font-bold">To</dt><dd>{review.envelope.to}</dd></div><div><dt className="font-bold">Cc</dt><dd>{review.envelope.cc.join(', ')||'None'}</dd></div></dl>
    <h3 className="font-semibold">{review.envelope.subject}</h3><p className="max-h-72 overflow-auto whitespace-pre-wrap break-words text-sm">{review.envelope.body}</p>
    <h3 className="text-sm font-bold">Attachments ({review.envelope.files.length})</h3>
    {review.envelope.files.map((f:any)=><div key={f.id} className="break-words rounded-lg bg-violet-50 p-3 text-sm">{f.name}<p className="text-xs text-muted">Version {f.version} · {Math.ceil(f.size/1024)} KB · SHA-256 {f.sha256.slice(0,12)}…</p></div>)}
    {!review.envelope.files.length&&<p className="text-sm text-muted">Text-only message</p>}
    {send.error&&<Alert tone="red">{send.error}</Alert>}
    <div className="flex justify-end gap-2"><Button variant="secondary" disabled={send.loading} onClick={()=>setReview(null)}>Edit draft</Button><Button loading={send.loading} onClick={()=>void send.run()}>Send email</Button></div>
   </div>}
  </Modal>
  <Modal open={organise} title="Categorise lender documents" onClose={()=>setOrganise(false)}><div className="space-y-4">
   <Field label="Partner case"><select className="w-full rounded-xl border border-line p-3" disabled={!!caseFilter} value={docCase} onChange={e=>setDocCase(e.target.value)}><option value="">Choose partner…</option>{cases.data?.map(c=><option key={c.id} value={c.id}>{c.partner_name} · {c.reference}</option>)}</select></Field>
   <Field label="Process"><select className="w-full rounded-xl border border-line p-3" value={docProcess} onChange={e=>setDocProcess(e.target.value)}>{['ONBOARDING_INTAKE','AGENCY','PROVIDER_AGREEMENTS','KYC','SANDBOX','OPERATIONS','OTHER'].map(p=><option key={p} value={p}>{p.replaceAll('_',' ')}</option>)}</select></Field>
   <div className="max-h-72 space-y-3 overflow-auto">{files.data?.map(d=><label key={refKey(d)} className="flex items-start gap-3 rounded-lg bg-violet-50 p-3 text-sm"><input type="checkbox" className="mt-1 h-5 w-5 shrink-0" checked={docRefs.some(r=>refKey(r)===refKey(d))} onChange={e=>setDocRefs(e.target.checked?[...docRefs,{kind:d.kind,id:d.id}]:docRefs.filter(r=>refKey(r)!==refKey(d)))}/><span className="min-w-0 break-words">{d.name}<span className="block text-xs text-muted">v{d.version} · {d.status}</span></span></label>)}</div>
   {categorise.error&&<Alert tone="red">{categorise.error}</Alert>}<Button disabled={!docCase||!docRefs.length} loading={categorise.loading} onClick={()=>void categorise.run()}>Save categories</Button>
  </div></Modal>
  <Modal open={verify} title="Verify partner contact" onClose={()=>setVerify(false)}>
   <div className="space-y-4"><Field label="Name"><Input value={contactName} onChange={e=>setContactName(e.target.value)}/></Field><Field label="Email"><Input type="email" value={email} onChange={e=>setEmail(e.target.value)}/></Field>
    <label className="flex items-start gap-3 text-sm"><input type="checkbox" className="mt-1 h-5 w-5" checked={verified} onChange={e=>setVerified(e.target.checked)}/>I verified this address as an authorised lender or partner contact for this case.</label>
    {verifyContact.error&&<Alert tone="red">{verifyContact.error}</Alert>}<Button disabled={!verified||!contactName||!email} loading={verifyContact.loading} onClick={()=>void verifyContact.run()}>Save verified contact</Button></div>
  </Modal>
  <Modal open={!!view} title={view?.subject||'Email'} onClose={()=>setView(null)}>
   {view&&<div className="space-y-4"><p className="text-sm font-bold">{view.partner_name} · {view.status.replaceAll('_',' ')}</p>
    <p className="break-words text-xs text-muted">Case {view.case_reference} · {view.process_key.replaceAll('_',' ')}<br/>From {view.review_snapshot?.from}<br/>To {Array.isArray(view.review_snapshot?.to)?view.review_snapshot.to.join(', '):view.review_snapshot?.to}<br/>Cc {view.review_snapshot?.cc?.join(', ')||'None'}</p>
    <p className="max-h-80 overflow-auto whitespace-pre-wrap break-words text-sm">{view.body}</p>
    {(view.review_snapshot?.files??[]).map((f:any,i:number)=><p key={i} className="break-words rounded-lg bg-violet-50 p-2 text-sm">{f.name} · v{f.version}</p>)}
    {view.internet_message_id&&['ACCEPTED','DELIVERED','RECEIVED'].includes(view.status)&&<Button onClick={()=>reply(view)}>Reply in this thread</Button>}
    {!view.internet_message_id&&view.direction==='OUTBOUND'&&<p className="text-xs text-muted">Refresh mail to confirm the message identifier before replying.</p>}
   </div>}
  </Modal>
 </Card>;
}

export function PartnerSignedDocuments({lenderId,selected,onChange}:{lenderId:string;selected:MailRef[];onChange:(refs:MailRef[])=>void}){
 const docs=useApi(c=>c.request<Doc[]>('GET','/admin/lenders/'+lenderId+'/payment-partner-mail/documents'),[lenderId]);
 return <div className="space-y-3">
  <h3 className="text-sm font-bold">Signed contracts and legal records</h3>
  {docs.error&&<Alert tone="red">{docs.error}</Alert>}
  {docs.loading&&!docs.data?<Loading/>:docs.data?.filter(d=>d.kind!=='ACCREDITATION').map(d=><label key={refKey(d)} className="flex items-start gap-3 rounded-xl bg-violet-50 p-3 text-sm">
   <input type="checkbox" className="mt-1 h-5 w-5 shrink-0" aria-label={'Select '+d.name+' for partner email'} disabled={!!d.restricted} checked={selected.some(r=>refKey(r)===refKey(d))} onChange={e=>onChange(e.target.checked?[...selected,{id:d.id,kind:d.kind}]:selected.filter(r=>refKey(r)!==refKey(d)))}/>
   <span className="min-w-0 break-words">{d.name}<span className="block text-xs text-muted">Version {d.version} · {d.status}</span>{d.restricted&&<span className="block text-xs text-amber-800">{d.restricted}</span>}</span>
  </label>)}
 </div>;
}
