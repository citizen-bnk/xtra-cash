'use client';
import { useState } from 'react';
import { Alert, Button, Card, Field, Input, Modal, PageHeader } from './components';
import { useAction, useApi, useAuth } from './api';

type Message={uid:string;from:string;subject:string;date:string};
export function MailboxPage({scope='lender'}:{scope?:'lender'|'office'}) {
 const {client}=useAuth();
 const status=useApi(c=>c.request<{connected:boolean;address:string|null}>('GET','/mailbox'));
 const [address,setAddress]=useState(''),[password,setPassword]=useState('');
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
 return <div className="mx-auto max-w-3xl space-y-4 p-4">
  <PageHeader title="Email inbox"/>
  <Card className="space-y-2">
   <h2 className="font-semibold">XTRA-CASH partner mail</h2>
   <p className="text-sm text-muted">Read correspondence linked to your partner account.</p>
   <a className="inline-flex rounded-xl bg-violet-700 px-4 py-2 text-sm font-semibold text-white"
    href={scope==='office'?'/partner-inboxes':'/lender/inbox'}>Open partner inbox ›</a>
  </Card>
  {!status.data?.connected&&<details className="rounded-xl border border-line p-3">
   <summary className="cursor-pointer font-semibold">Connect a personal Zoho mailbox</summary>
   <div className="mt-3">
  {status.error&&<Alert tone="red">{status.error}</Alert>}
  <Card className="space-y-3">
   <h2 className="font-semibold">Connect Zoho Mail</h2>
   <p className="text-sm text-muted">Use your mailbox address and a Zoho app password. Only your XTRA-CASH account can access this connection.</p>
   <form className="space-y-3" onSubmit={e=>{e.preventDefault();void connect.run();}}>
    <Field label="Zoho email"><Input type="email" required value={address} onChange={e=>setAddress(e.target.value)} autoComplete="email"/></Field>
    <Field label="App password"><Input type="password" required value={password} onChange={e=>setPassword(e.target.value)} autoComplete="off"/></Field>
    {connect.error&&<Alert tone="red">{connect.error}</Alert>}
    <Button type="submit" loading={connect.loading}>Connect inbox</Button>
   </form>
  </Card></div></details>}
  {status.data?.connected&&<Card className="space-y-3">
   <div className="flex flex-wrap items-center justify-between gap-2"><strong>{status.data.address}</strong>
    <div className="flex gap-2"><Button size="sm" variant="secondary" onClick={()=>void list.reload()}>Refresh</Button>
    <Button size="sm" variant="secondary" loading={disconnect.loading} onClick={()=>{if(window.confirm('Disconnect this mailbox?'))void disconnect.run();}}>Disconnect</Button></div></div>
   {(list.error||read.error||disconnect.error)&&<Alert tone="red">{list.error||read.error||disconnect.error}</Alert>}
   {!list.loading&&!list.data?.messages.length&&<p className="text-sm text-muted">No messages in your inbox.</p>}
   {list.data?.messages.map(m=><button key={m.uid} className="flex w-full items-center gap-3 border-b border-line py-3 text-left" onClick={()=>void read.run(m)}>
    <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{m.subject}</span>
     <span className="block truncate text-xs text-muted">{m.from} · {m.date}</span></span><span aria-hidden>›</span></button>)}
  </Card>}
  <Modal open={!!selected} title={selected?.subject??'Email'} onClose={()=>setSelected(null)}>
   {selected&&<div className="space-y-3"><p className="text-xs text-muted">{selected.from} · {selected.date}</p>
    <p className="max-h-96 overflow-auto whitespace-pre-wrap break-words text-sm">{selected.body}</p>
    {selected.possiblyTruncated&&<p className="text-xs text-muted">Open the original in Zoho for the complete message and attachments.</p>}</div>}
  </Modal>
 </div>;
}
