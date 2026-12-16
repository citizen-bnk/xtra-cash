'use client';

import { useState } from 'react';
import { Alert, Button, Card } from './components';
import { useAction, useApi, useClient } from './api';
import { SignatureInput } from './signature-input';

export function SignatureProfile() {
  const client=useClient();
  const saved=useApi(c=>c.request<{signature:string|null}>('GET','/me/signature'));
  const authorizations=useApi(c=>c.request<{id:string;lender_name:string;version:string;side:string;expires_at:string}[]>('GET','/me/signature/authorizations'));
  const revoke=useAction(async(id:string)=>{
    await client.request('DELETE','/me/signature/authorizations/'+id);
    setMessage('Signing authorization revoked.');await authorizations.reload();
  });
  const [editing,setEditing]=useState(false);
  const [image,setImage]=useState('');
  const [message,setMessage]=useState('');
  const save=useAction(async()=>{
    await client.request('PUT','/me/signature',{signature:image});
    setEditing(false);setImage('');setMessage('Signature saved.');await saved.reload();
  });
  const remove=useAction(async()=>{
    await client.request('DELETE','/me/signature');
    setEditing(false);setImage('');setMessage('Saved signature removed. Previously signed records remain unchanged.');await Promise.all([saved.reload(),authorizations.reload()]);
  });
  return <Card className="space-y-3 p-4">
    <h2 className="font-bold">Electronic signature</h2>
    <p className="text-sm text-muted">Save a signature for reuse. Each agreement requires your consent. You can authorise a reviewed agency agreement to be signed when requested.</p>
    {saved.error&&<Alert tone="red">{saved.error}</Alert>}
    {saved.data?.signature&&!editing&&<img src={saved.data.signature} alt="Your saved signature" className="h-20 max-w-full rounded-xl border bg-white object-contain"/>}
    {!editing&&<div className="flex flex-wrap gap-2">
      <Button variant="secondary" onClick={()=>{setMessage('');setEditing(true);}}>{saved.data?.signature?'Replace signature':'Create signature'}</Button>
      {saved.data?.signature&&<Button variant="ghost" onClick={()=>{if(window.confirm('Remove your saved signature? Previously signed agreements will retain their recorded signatures.'))remove.run();}} loading={remove.loading}>Remove</Button>}
    </div>}
    {editing&&<><SignatureInput onChange={setImage}/>
      <div className="flex gap-2"><Button disabled={!image} loading={save.loading} onClick={()=>save.run()}>Save signature</Button>
      <Button variant="secondary" onClick={()=>{setEditing(false);setImage('');}}>Cancel</Button></div></>}
    {!!authorizations.data?.length&&<div className="space-y-2"><h3 className="font-semibold">Pending signing authorisations</h3>
      {authorizations.data.map(a=><div key={a.id} className="flex items-center gap-2 rounded-lg border p-2 text-sm">
        <span className="flex-1">{a.lender_name} · v{a.version} · expires {new Date(a.expires_at).toLocaleString()}</span>
        <Button size="sm" variant="secondary" loading={revoke.loading} onClick={()=>revoke.run(a.id)}>Revoke</Button>
      </div>)}</div>}
    {(save.error||remove.error||revoke.error||authorizations.error)&&<Alert tone="red">{save.error||remove.error||revoke.error||authorizations.error}</Alert>}
    {message&&<p role="status" className="text-sm text-muted">{message}</p>}
  </Card>;
}
