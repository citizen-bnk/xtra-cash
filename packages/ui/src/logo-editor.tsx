'use client';
import { useEffect, useState } from 'react';
import { Alert, Button, Card } from './components';
import { useAction, useApi, useAuth } from './api';

export function LogoEditor({lenderId}:{lenderId?:string}) {
 const path=lenderId?'/admin/lenders/'+lenderId+'/logo':'/lender/logo';
 const logo=useApi(c=>c.request<{version:string|null;preview:string|null}>('GET',path),[path]);
 const {client}=useAuth();
 const [file,setFile]=useState<File|null>(null),[preview,setPreview]=useState<string|null>(null);
 useEffect(()=>{
  if(!file) {setPreview(null);return;}
  const url=URL.createObjectURL(file);setPreview(url);return ()=>URL.revokeObjectURL(url);
 },[file]);
 const upload=useAction(async()=>{
  if(!file) return;
  const form=new FormData();form.append('file',file);
  await client.request('POST',path,form);setFile(null);await logo.reload();
 });
 const remove=useAction(async()=>{await client.request('POST',path+'/remove',{});setFile(null);await logo.reload();});
 const src=preview??logo.data?.preview;
 return <Card className="space-y-3">
  <h2 className="font-bold">Lender document logo</h2>
  {src?<img src={src} alt="Lender logo preview" className="max-h-24 max-w-52 rounded-lg border bg-white object-contain"/>:
   <p className="text-sm text-muted">Legal company name will be used.</p>}
  {!lenderId&&<>
   <label className="block text-sm">Choose PNG or JPEG, up to 2 MB
    <input type="file" accept="image/png,image/jpeg" className="mt-2 block w-full text-sm" onChange={e=>{const f=e.target.files?.[0];setFile(f&&f.size<=2097152?f:null);}}/>
   </label>
   <div className="flex flex-wrap gap-2">
    <Button size="sm" disabled={!file} loading={upload.loading} onClick={()=>upload.run()}>Save logo</Button>
    {logo.data?.version&&<Button size="sm" variant="secondary" loading={remove.loading} onClick={()=>remove.run()}>Remove logo</Button>}
   </div>
  </>}
  <p className="text-xs text-muted">New paperwork uses this logo. Previously issued agreements retain their original branding.</p>
  {(logo.error||upload.error||remove.error)&&<Alert tone="red">{logo.error||upload.error||remove.error}</Alert>}
 </Card>;
}
