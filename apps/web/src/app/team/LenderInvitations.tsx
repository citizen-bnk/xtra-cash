'use client';
import { useState } from 'react';
import { Alert, Button, Card, Field, Input, RecordLine, useAction, useApi, useClient } from '@xtra/ui';

type Invitation = { id:string; lender_id:string; name:string; accreditation_status:string; claimed_at:string|null;
  expires_at:string; revoked_at:string|null; email_status:string|null };

export default function LenderInvitations() {
  const delivery=useApi(c=>c.request<{email:boolean}>('GET','/notifications/configuration'));
  const client=useClient();
  const history=useApi(c=>c.request<Invitation[]>('GET','/lender-onboarding/invitations'));
  const [message,setMessage]=useState('');
  const send=useAction(async (form:HTMLFormElement)=>{
    const data=new FormData(form);
    await client.request('POST','/lender-onboarding/invitations',{name:data.get('name'),email:data.get('email')});
    form.reset();
    setMessage('Invitation queued. Email status is shown below.');
    await history.reload();
  });
  return <Card className="space-y-4">
    <h2 className="text-xl font-bold">Micro-lender invitations</h2>
    {delivery.data?.email===false&&<Alert tone="amber">Email delivery is awaiting setup. New invitations will remain queued.</Alert>}
    <form className="grid items-end gap-3 sm:grid-cols-3" onSubmit={e=>{e.preventDefault();send.run(e.currentTarget);}}>
      <Field label="Lending business"><Input name="name" required minLength={2} maxLength={120}/></Field>
      <Field label="Representative’s email"><Input name="email" type="email" required maxLength={254}/></Field>
      <Button type="submit" loading={send.loading}>Invite lender</Button>
    </form>
    {(send.error||history.error)&&<Alert tone="red">{send.error||history.error}</Alert>}
    {message&&<p role="status" className="text-sm">{message}</p>}
    <div className="flex items-center justify-between"><h3 className="font-semibold">Your invitations</h3>
      <Button type="button" size="sm" variant="secondary" onClick={()=>void history.reload()}>Refresh</Button></div>
    {history.data?.map(row=><RecordLine key={row.id} title={row.name}
      description={row.email_status==='ACCEPTED'?'Email accepted by provider':row.email_status==='FAILED'?'Email retry pending':row.email_status==='UNAVAILABLE'?'Email unavailable':'Email queued'}
      status={row.claimed_at?row.accreditation_status:row.revoked_at?'Superseded':Date.parse(row.expires_at)<=Date.now()?'Expired':'Awaiting registration'}/>)}
    {history.data?.length===0&&<p className="text-sm text-muted">No invitations yet.</p>}
  </Card>;
}
