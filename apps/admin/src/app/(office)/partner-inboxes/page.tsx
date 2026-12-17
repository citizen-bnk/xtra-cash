'use client';
import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Card, Modal, PageHeader, useAction, useApi, useAuth } from '@xtra/ui';

type Inbox={key:string;name:string;address:string};
type Message={id:string;direction:string;sender:string|null;subject:string;status:string;created_at:string};
type Content={subject:string;body:string;held:boolean};
export default function PartnerInboxes() {
 const directory=useApi(c=>c.request<Inbox[]>('GET','/partner-compliance/office/inboxes'));
 const [key,setKey]=useState('');
 useEffect(()=>{setKey(new URLSearchParams(window.location.search).get('case')??'');},[]);
 const selected=directory.data?.find(i=>i.key===key)??directory.data?.[0];
 return <div className="space-y-4">
  <PageHeader title="Partner inboxes" subtitle="Read shared lender correspondence and forward to the linked profile."/>
  {directory.error&&<Alert tone="red">{directory.error}</Alert>}
  {directory.data?.length===0&&<Card>No enabled partner inboxes.</Card>}
  {!!directory.data?.length&&<select aria-label="Partner inbox" value={selected?.key} onChange={e=>setKey(e.target.value)}
   className="w-full rounded-xl border border-line bg-surface p-3">
   {directory.data.map(i=><option key={i.key} value={i.key}>{i.name} · {i.address}</option>)}
  </select>}
  {selected&&<InboxView key={selected.key} inbox={selected}/>}
 </div>;
}
function InboxView({inbox}:{inbox:Inbox}) {
 const {client}=useAuth();
 const path='/partner-compliance/'+inbox.key;
 const data=useApi(c=>c.request<{messages:Message[]}>('GET',path),[path]);
 const forwarding=useApi(c=>c.request<{email:string|null;records:{message_id:string;status:string|null;active:boolean|null;rule_id:string|null}[]}>('GET',path+'/forwarding'),[path]);
 const [reading,setReading]=useState<Content|null>(null);
 const opened=useRef(false);
 const [forwardId,setForwardId]=useState<string|null>(null);
 const [confirmed,setConfirmed]=useState(false),[future,setFuture]=useState(false),[result,setResult]=useState('');
 const sync=useAction(async()=>{await client.request('POST',path+'/inbox/sync',{});await data.reload();await forwarding.reload();});
 const read=useAction(async(id:string)=>{setReading(await client.request<Content>('GET',path+'/messages/'+id+'/read'));});
 useEffect(()=>{
  const requested=new URLSearchParams(window.location.search).get('message');
  if(requested&&data.data?.messages.some(m=>m.id===requested&&m.direction==='INBOUND')&&!opened.current){
   opened.current=true;void read.run(requested);
  }
 },[data.data]);
 const forward=useAction(async()=>{
  if(!forwardId)return;
  const response=await client.request<{accepted:boolean}>('POST',path+'/messages/'+forwardId+'/forward',{confirmed:true,future,original:!future});
  setResult(response.accepted?'Forward accepted by the email provider.':'Delivery unconfirmed. Review the audit record.');
  setForwardId(null);await forwarding.reload();
 });
 const link=useAction(async()=>{
  if(!forwardId)return;
  await client.request('POST',path+'/messages/'+forwardId+'/send-inbox-link',{confirmed:true});
  setResult('Secure inbox link queued for the linked lender. Check notification delivery for confirmation.');
  setForwardId(null);
 });
 const revoke=useAction(async(id:string)=>{await client.request('POST',path+'/forwarding/'+id+'/revoke',{});await forwarding.reload();});
 return <Card className="space-y-3">
  <div className="flex items-center justify-between gap-2"><div><h2 className="font-bold">{inbox.name}</h2><p className="text-sm text-muted">{inbox.address}</p></div>
   <Button variant="secondary" loading={sync.loading} onClick={()=>void sync.run()}>Refresh</Button></div>
  {(data.error||sync.error||read.error||forward.error||link.error||revoke.error||forwarding.error)&&<Alert tone="red">{data.error||sync.error||read.error||forward.error||link.error||revoke.error||forwarding.error}</Alert>}
  {result&&<Alert tone="amber">{result}</Alert>}
  {!data.loading&&!data.data?.messages.length&&<p className="text-sm text-muted">No messages yet.</p>}
  {data.data?.messages.filter(m=>m.direction==='INBOUND').map(m=>{
   const record=forwarding.data?.records.find(r=>r.message_id===m.id);
   return <div key={m.id} className="flex flex-wrap items-center gap-2 border-b border-line py-3">
    <div className="min-w-0 flex-1"><p className="truncate font-semibold">{m.subject}</p>
    <p className="truncate text-xs text-muted">{m.sender} · {new Date(m.created_at).toLocaleDateString()}</p></div>
    <Button size="sm" variant="secondary" onClick={()=>void read.run(m.id)}>Read</Button>
    <Button size="sm" variant="secondary" onClick={()=>{setForwardId(m.id);setConfirmed(false);setFuture(false);}}>Send / forward</Button>
    {record?.status&&<span className="text-xs text-muted">{record.status.replaceAll('_',' ')}</span>}
    {record?.active&&record.rule_id&&<Button size="sm" variant="secondary" onClick={()=>void revoke.run(record.rule_id!)}>Stop forwarding</Button>}
   </div>;
  })}
  <Modal open={!!reading} title={reading?.subject??'Email'} onClose={()=>setReading(null)}>
   <p className="max-h-96 overflow-auto whitespace-pre-wrap break-words text-sm">{reading?.held?'Private verification content is available to the authorized lender only.':reading?.body}</p>
  </Modal>
  <Modal open={!!forwardId} title="Forward to lender" onClose={()=>setForwardId(null)}>
   <div className="space-y-3"><p className="text-sm">Send an email to {forwarding.data?.email??'the linked profile'}.</p>
    <p className="text-xs text-muted">Original email formatting is sent only to the linked lender. Attachments are excluded.</p>
    <label className="flex gap-2 text-sm"><input type="checkbox" checked={future} onChange={e=>setFuture(e.target.checked)}/>Forward future replies as text only</label>
    <label className="flex gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>Authorize email to the linked lender</label>
    <div className="flex flex-wrap gap-2">
     <Button disabled={!confirmed||!forwarding.data?.email} loading={link.loading} onClick={()=>void link.run()}>Send secure inbox link</Button>
     <Button variant="secondary" disabled={!confirmed||!forwarding.data?.email} loading={forward.loading} onClick={()=>void forward.run()}>{future?'Forward text and future replies':'Forward original email'}</Button>
    </div>
    <p className="text-xs text-muted">The secure link opens the message after sign-in. Use the secure link if you prefer to keep private content in XTRA-CASH.</p>
    {link.error&&<Alert tone="red">{link.error}</Alert>}
    {forward.error&&<Alert tone="red">{forward.error}</Alert>}
   </div>
  </Modal>
 </Card>;
}
