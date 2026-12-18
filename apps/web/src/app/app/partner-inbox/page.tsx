'use client';
import { useEffect, useRef, useState } from 'react';
import { OfferConversation, Alert, Button, Card, Field, Input, Loading, Modal, PageHeader, Textarea, useAction, useApi, useAuth, useToast } from '@xtra/ui';

type Message={id:string;direction:string;sender:string|null;recipient:string|null;subject:string;body:string;status:string;created_at:string};
type Inbox={entity:string;case:{inbox_enabled:boolean;inbox_address:string|null}|null;canDraft:boolean;messages:Message[]};

export default function Page() {
 const [params,setParams]=useState<URLSearchParams>();
 useEffect(()=>setParams(new URLSearchParams(window.location.search)),[]);
 if(!params)return <Loading/>;
 const application=params.get('application'),lender=params.get('lender'),message=params.get('message');
 if(application&&lender&&message&&[application,lender,message].every(x=>/^[\w-]{1,80}$/.test(x))){
   return <Card className="mx-auto max-w-2xl space-y-3">
    <PageHeader title="Loan messages"/>
    <OfferConversation applicationId={application} lenderId={lender} focusId={message}/>
   </Card>;
 }
 return <PartnerInbox/>;
}

function PartnerInbox() {
 const cases=useApi(c=>c.request<{id:string;name:string}[]>('GET','/partner-compliance/mine'));
 const [selected,setSelected]=useState('');
 useEffect(()=>{if(!cases.data?.length)return;
  const requested=new URLSearchParams(window.location.search).get('case');
  setSelected(requested ? cases.data.find(c=>c.id===requested)?.id??'' : cases.data[0]!.id);
 },[cases.data]);
 return <div className="mx-auto max-w-3xl space-y-4 p-4">
  <PageHeader title="Partner inbox"/>
  {cases.loading&&!cases.data&&<Loading/>}
  {cases.error&&<Alert tone="red">{cases.error}</Alert>}
  {cases.data?.length===0&&<p className="text-sm">No partner inboxes are linked to this account.</p>}
  {!!cases.data?.length&&cases.data.length>1&&<select className="w-full rounded-xl border border-line p-3" value={selected} onChange={e=>setSelected(e.target.value)}>
   {cases.data.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select>}
  {!!cases.data?.length&&!selected&&<Alert tone="amber">This inbox is unavailable for this account.</Alert>}
  {selected&&<InboxView key={selected} id={selected}/>}
 </div>;
}

function InboxView({id}:{id:string}) {
 const {client}=useAuth(), toast=useToast();
 const path='/partner-compliance/'+id;
 const inbox=useApi(c=>c.request<Inbox>('GET',path),[path]);
 const [reading,setReading]=useState<{id:string;subject:string;body:string;held:boolean;privateMessage?:boolean;links?:string[];linkLabels?:string[];sender:string|null}|null>(null);
 const [subject,setSubject]=useState(''),[body,setBody]=useState(''),[replying,setReplying]=useState(false);
 const opened=useRef(false);
 const sync=useAction(async()=>{const r=await client.request<{imported:number}>('POST',path+'/inbox/sync',{});
  await inbox.reload();return r;});
 const read=useAction(async(m:Pick<Message,'id'|'sender'>)=>{
  const content=await client.request<{subject:string;body:string;held:boolean;privateMessage?:boolean;links?:string[];linkLabels?:string[]}>('GET',path+'/messages/'+m.id+'/read');
  setReading({...content,id:m.id,sender:m.sender});setSubject('Re: '+content.subject);setBody('');setReplying(false);
 });
 const send=useAction(async()=>{
  if(!reading)return;
  const result=await client.request<{accepted:boolean}>('POST',path+'/messages/'+reading.id+'/reply',{subject,body});
  if(!result.accepted){toast('Delivery is unconfirmed. Contact support before retrying.','err');setReading(null);await inbox.reload();return;}
  toast('Reply accepted for delivery.');setReading(null);await inbox.reload();
 });
 useEffect(()=>{void sync.run();},[id]); // Refresh only when opening this inbox.
 useEffect(()=>{
  const requested=new URLSearchParams(window.location.search).get('message');
  const message=inbox.data?.messages.find(m=>m.id===requested&&m.direction==='INBOUND');
  if(requested&&/^[a-f0-9-]{36}$/i.test(requested)&&inbox.data&&!opened.current){opened.current=true;void read.run(message??{id:requested,sender:null});}
 },[inbox.data]);
 return <Card className="space-y-3">
  <div className="flex items-center justify-between gap-2"><div><h2 className="font-bold">{inbox.data?.entity??'Partner inbox'}</h2>
   <p className="text-xs text-muted">{inbox.data?.case?.inbox_address}</p></div>
   <Button size="sm" variant="secondary" loading={sync.loading} onClick={()=>void sync.run()}>Refresh</Button></div>
  {sync.error&&<Alert tone="amber">{sync.error}</Alert>}
  {inbox.error&&<Alert tone="red">{inbox.error}</Alert>}
  {read.error&&<Alert tone="red">{read.error}</Alert>}
  {!inbox.data?.case?.inbox_enabled&&inbox.data&&<p className="text-sm">This inbox is not enabled.</p>}
  {inbox.data?.messages.length===0&&<p className="text-sm text-muted">No messages yet.</p>}
  {inbox.data?.messages.map(m=><div key={m.id} className="flex items-center gap-3 border-b border-line py-3">
   <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{m.subject}</p>
    <p className="truncate text-xs text-muted">{m.direction==='INBOUND'?m.sender:m.recipient} · {new Date(m.created_at).toLocaleDateString()} · {m.direction==='INBOUND'?'Received':m.status.replaceAll('_',' ')}</p></div>
   {m.direction==='INBOUND'&&<Button size="sm" variant="secondary" loading={read.loading} onClick={()=>void read.run(m)}>Read</Button>}
  </div>)}
  <Modal open={!!reading} title={replying?'Reply':reading?.subject??'Email'} onClose={()=>{if(!send.loading)setReading(null);}}>
   {reading&&<div className="space-y-3">
    <p className="text-xs text-muted">{replying?'To: ': 'From: '}{reading.sender}</p>
    {reading.held?<Alert tone="amber">Private verification content must be opened directly with the provider.</Alert>:
     replying?<><Field label="Subject"><Input value={subject} onChange={e=>setSubject(e.target.value)} maxLength={160}/></Field>
      <Field label="Reply"><Textarea value={body} onChange={e=>setBody(e.target.value)} rows={6} maxLength={4000}/></Field>
      {send.error&&<Alert tone="red">{send.error}</Alert>}
      <div className="flex justify-end gap-2"><Button variant="secondary" onClick={()=>setReplying(false)}>Back</Button>
       <Button loading={send.loading} disabled={body.trim().length<3||subject.trim().length<3} onClick={()=>void send.run()}>Send reply</Button></div></>:
     <>{reading.privateMessage&&!!reading.links?.length&&<div className="space-y-2">
        {reading.links.map((link,i)=><a key={link} href={link} target="_blank" rel="noopener noreferrer"
          className="inline-flex items-center justify-center rounded-xl bg-violet-700 px-4 py-3 text-sm font-semibold text-white">
          {reading.linkLabels?.[i]||'Open provider form'}
        </a>)}
      </div>}
      <div className="max-h-96 space-y-3 overflow-auto text-sm leading-relaxed">{reading.body.split(/\n\s*\n/).map((paragraph,i)=><p key={i} className="whitespace-pre-line break-words">{paragraph}</p>)}</div>
      {reading.privateMessage&&!reading.links?.length&&<Alert tone="amber">This email did not contain an accessible provider action link. Request a new onboarding link from the provider.</Alert>}
      {reading.privateMessage&&<p className="text-xs text-muted">Complete personal verification with the named signatory. Keep codes private.</p>}
      {inbox.data?.canDraft&&!reading.privateMessage&&<Button onClick={()=>setReplying(true)}>Reply</Button>}</>}
   </div>}
  </Modal>
 </Card>;
}
