'use client';

import { useState } from 'react';
import { Alert, Button, Card } from './components';
import { useAction, useApi, useClient } from './api';
import { SignatureInput } from './signature-input';

export function SignatureProfile() {
  const client=useClient();
  const saved=useApi(c=>c.request<{signature:string|null}>('GET','/me/signature'));
  const [editing,setEditing]=useState(false);
  const [image,setImage]=useState('');
  const [message,setMessage]=useState('');
  const save=useAction(async()=>{
    await client.request('PUT','/me/signature',{signature:image});
    setEditing(false);setImage('');setMessage('Signature saved.');await saved.reload();
  });
  const remove=useAction(async()=>{
    await client.request('DELETE','/me/signature');
    setEditing(false);setImage('');setMessage('Saved signature removed. Previously signed records remain unchanged.');await saved.reload();
  });
  return <Card className="space-y-3 p-4">
    <h2 className="font-bold">Electronic signature</h2>
    <p className="text-sm text-muted">Save a personal signature for future agreements. You must approve each agreement separately.</p>
    {saved.error&&<Alert tone="red">{saved.error}</Alert>}
    {saved.data?.signature&&!editing&&<img src={saved.data.signature} alt="Your saved signature" className="h-20 max-w-full rounded-xl border bg-white object-contain"/>}
    {!editing&&<div className="flex flex-wrap gap-2">
      <Button variant="secondary" onClick={()=>{setMessage('');setEditing(true);}}>{saved.data?.signature?'Replace signature':'Create signature'}</Button>
      {saved.data?.signature&&<Button variant="ghost" onClick={()=>{if(window.confirm('Remove your saved signature? Previously signed agreements will retain their recorded signatures.'))remove.run();}} loading={remove.loading}>Remove</Button>}
    </div>}
    {editing&&<><SignatureInput onChange={setImage}/>
      <div className="flex gap-2"><Button disabled={!image} loading={save.loading} onClick={()=>save.run()}>Save signature</Button>
      <Button variant="secondary" onClick={()=>{setEditing(false);setImage('');}}>Cancel</Button></div></>}
    {(save.error||remove.error)&&<Alert tone="red">{save.error||remove.error}</Alert>}
    {message&&<p role="status" className="text-sm text-muted">{message}</p>}
  </Card>;
}
