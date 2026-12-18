'use client';
import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Card, Field, Input, Modal, PageHeader } from './components';
import { useAction, useApi, useAuth } from './api';

type Draft={mode:'compose'|'reply'|'forward';sender:string;to:string;subject:string;body:string;uid?:string};
type Message={uid:string;from:string;subject:string;date:string};
export function MailboxPage() {
 const {client,me,loading}=useAuth();
 const status=useApi(c=>c.request<{canSend:boolean;connected:boolean;address:string|null;oauthReady:boolean}>('GET','/mailbox'));
 const [address,setAddress]=useState(''),[password,setPassword]=useState('');
 const [oauthNotice,setOauthNotice]=useState('');
 const callbackHandled=useRef(false);
 const startOAuth=useAction(async(send=false)=>{
   const result=await client.request<{url:string;state:string}>('POST','/mailbox/oauth/start',{address:send?status.data?.address:address,send});
   sessionStorage.setItem('xtra-zoho-oauth-state',result.state);
   window.location.assign(result.url);
 });
 const finishOAuth=useAction(async(code:string,state:string)=>{
   await client.request('POST','/mailbox/oauth/complete',{code,state});
   setPassword('');setOauthNotice('Zoho mailbox connected.');await status.reload();
 });
 useEffect(()=>{
   if(loading||!me||callbackHandled.current)return;
   const url=new URL(window.location.href);
   const code=url.searchParams.get('code'),state=url.searchParams.get('state'),error=url.searchParams.get('error');
   if(!code&&!error)return;
   callbackHandled.current=true;
   const expected=sessionStorage.getItem('xtra-zoho-oauth-state');
   sessionStorage.removeItem('xtra-zoho-oauth-state');
   for(const key of ['code','state','location','accounts-server','error','error_description'])url.searchParams.delete(key);
   window.history.replaceState(null,'',url.pathname+url.search+url.hash);
   if(error||!code||!state||!expected||state!==expected) {
     setOauthNotice('Zoho sign-in was cancelled or expired. Please connect again.');return;
   }
   void finishOAuth.run(code,state);
 },[loading,me,finishOAuth.run]);
 const [selected,setSelected]=useState<(Message & {body:string;possiblyTruncated:boolean})|null>(null);
 const list=useApi(c=>status.data?.connected?c.request<{messages:Message[]}>('GET','/mailbox/messages'):Promise.resolve({messages:[]}),[status.data?.connected,status.data?.address]);
 const connect=useAction(async()=>{
   await client.request('POST','/mailbox/connect',{address,password});
   setPassword('');await status.reload();
 });
 const disconnect=useAction(async()=>{
   await client.request('POST','/mailbox/disconnect',{});setSelected(null);await status.reload();
 });
 const read=useAction(async(m:Message)=>{
   const content=await client.request<Message & {body:string;possiblyTruncated:boolean}>('GET','/mailbox/messages/'+m.uid);
   setSelected(content);
 });
 const [draft,setDraft]=useState<Draft|null>(null);
 const sending=useRef(false);
 const send=useAction(async(message:Draft)=>{
   if(sending.current)return;
   sending.current=true;
   try {
     await client.request('POST','/mailbox/send',message);
     setDraft(null);setOauthNotice('Message sent.');
   } finally {sending.current=false;}
 });
 function compose(mode:Draft['mode']){
   const source=mode==='compose'?null:selected;
   const reply=mode==='reply';
   const prefix=reply?'Re: ':'Fwd: ';
   const subject=source?prefix+source.subject.replace(reply?/^re:\s*/i:/^fwd?:\s*/i,''):'';
   setDraft({mode,sender:status.data!.address!,uid:source?.uid,
     to:reply&&source?source.from.match(/<([^<>]+)>/)?.[1]??source.from:'',
     subject:subject.replace(/[\r\n]/g,' ').slice(0,300),
     body:source&&!reply?['','','---------- Forwarded message ----------','From: '+source.from,
       'Date: '+source.date,'Subject: '+source.subject,'',source.body].join('\n'):''});
   setSelected(null);send.setError(null);setOauthNotice('');
 }
 function closeDraft(){
   if(!sending.current&&(!draft?.body.trim()||window.confirm('Discard this message?')))setDraft(null);
 }
 return <div className="mx-auto max-w-3xl space-y-4 p-4">
  <PageHeader title="Email inbox"/>
  {oauthNotice&&<Alert tone="blue">{oauthNotice}</Alert>}
  {finishOAuth.error&&<Alert tone="red">{finishOAuth.error}</Alert>}
  <Card className="space-y-2">
   <h2 className="font-semibold">XTRA-CASH partner mail</h2>
   <p className="text-sm text-muted">Read correspondence linked to your partner account.</p>
   <a className="inline-flex rounded-xl bg-violet-700 px-4 py-2 text-sm font-semibold text-white"
    href="/partner-inboxes">Open partner inbox ›</a>
  </Card>
  {!status.data?.connected&&<details className="rounded-xl border border-line p-3">
   <summary className="cursor-pointer font-semibold">Connect a personal Zoho mailbox</summary>
   <div className="mt-3">
  {status.error&&<Alert tone="red">{status.error}</Alert>}
  <Card className="space-y-3">
   <h2 className="font-semibold">Connect Zoho Mail</h2>
   <p className="text-sm text-muted">Enter your Zoho mailbox address. If you use Google to sign in to Zoho, choose Google on the Zoho sign-in page.</p>
   <Field label="Zoho email"><Input type="email" required value={address} onChange={e=>setAddress(e.target.value)} autoComplete="email"/></Field>
   {status.data?.oauthReady?<Button disabled={!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address.trim())} loading={startOAuth.loading} onClick={()=>void startOAuth.run()}>Continue with Zoho</Button>
    :<p className="text-xs text-muted">Zoho sign-in is not configured yet. You can connect using a Zoho app password below.</p>}
   {startOAuth.error&&<Alert tone="red">{startOAuth.error}</Alert>}
   <details className="rounded-xl border border-line p-3"><summary className="cursor-pointer text-sm font-semibold">Use a Zoho app password instead</summary>
   <form className="space-y-3" onSubmit={e=>{e.preventDefault();void connect.run();}}>
    <p className="text-xs text-muted">Generate an app password in Zoho Accounts → Security → App passwords. IMAP must be enabled.</p>
    <Field label="App password"><Input type="password" required value={password} onChange={e=>setPassword(e.target.value)} autoComplete="off"/></Field>
    {connect.error&&<Alert tone="red">{connect.error}</Alert>}
    <Button type="submit" loading={connect.loading}>Connect inbox</Button>
   </form>
   </details>
  </Card></div></details>}
  {status.data?.connected&&<Card className="space-y-3">
   <div className="flex flex-wrap items-center justify-between gap-2"><strong>{status.data.address}</strong>
    <div className="flex flex-wrap gap-2">
    {status.data.canSend?<Button size="sm" onClick={()=>compose('compose')}>Compose</Button>
     :status.data.oauthReady&&<Button size="sm" loading={startOAuth.loading} onClick={()=>void startOAuth.run(true)}>Enable sending</Button>}
    <Button size="sm" variant="secondary" onClick={()=>void list.reload()}>Refresh</Button>
    <Button size="sm" variant="secondary" loading={disconnect.loading} onClick={()=>{if(window.confirm('Disconnect this mailbox?'))void disconnect.run();}}>Disconnect</Button></div></div>
   {startOAuth.error&&<Alert tone="red">{startOAuth.error}</Alert>}
   {(list.error||read.error||disconnect.error)&&<Alert tone="red">{list.error||read.error||disconnect.error}</Alert>}
   {!list.loading&&!list.data?.messages.length&&<p className="text-sm text-muted">No messages in your inbox.</p>}
   {list.data?.messages.map(m=><button key={m.uid} className="flex w-full items-center gap-3 border-b border-line py-3 text-left" onClick={()=>void read.run(m)}>
    <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{m.subject}</span>
     <span className="block truncate text-xs text-muted">{m.from} · {m.date}</span></span><span aria-hidden>›</span></button>)}
  </Card>}
  <Modal open={!!selected} title={selected?.subject??'Email'} onClose={()=>setSelected(null)}>
   {selected&&<div className="space-y-3"><p className="text-xs text-muted">{selected.from} · {selected.date}</p>
    {status.data?.canSend&&<div className="flex gap-2">
     <Button size="sm" onClick={()=>compose('reply')}>Reply</Button>
     <Button size="sm" variant="secondary" onClick={()=>compose('forward')}>Forward</Button>
    </div>}
    <p className="max-h-96 overflow-auto whitespace-pre-wrap break-words text-sm">{selected.body}</p>
    {selected.possiblyTruncated&&<p className="text-xs text-muted">Open the original in Zoho for the complete message and attachments.</p>}</div>}
  </Modal>
  <Modal open={!!draft} title={draft?.mode==='reply'?'Reply':draft?.mode==='forward'?'Forward':'New message'} onClose={closeDraft}>
   {draft&&<form className="space-y-3" onSubmit={e=>{e.preventDefault();void send.run(draft);}}>
    <p className="text-sm text-muted">From {draft.sender}</p>
    <Field label="To"><Input type="email" required maxLength={254} value={draft.to} onChange={e=>setDraft({...draft,to:e.target.value})}/></Field>
    <Field label="Subject"><Input required maxLength={300} value={draft.subject} onChange={e=>setDraft({...draft,subject:e.target.value})}/></Field>
    {draft.mode==='forward'&&<p className="text-xs text-muted">Only the text shown below will be forwarded. Attachments are excluded.</p>}
    <Field label="Message"><textarea className="w-full rounded-xl border border-line p-3 text-base" required rows={8} maxLength={50000} value={draft.body} onChange={e=>setDraft({...draft,body:e.target.value})}/></Field>
    {send.error&&<Alert tone="red">{send.error}</Alert>}
    <div className="flex justify-end gap-2">
     <Button type="button" variant="secondary" disabled={send.loading} onClick={closeDraft}>Cancel</Button>
     <Button type="submit" loading={send.loading} disabled={!draft.body.trim()||!draft.subject.trim()||!draft.to.trim()}>Send</Button>
    </div>
   </form>}
  </Modal>
 </div>;
}
