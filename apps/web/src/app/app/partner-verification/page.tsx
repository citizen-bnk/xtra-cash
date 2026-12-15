'use client';
import { Alert, Button, PageHeader, useAction, useApi, useAuth } from '@xtra/ui';
export default function Page() {
 const {client}=useAuth();
 const list=useApi(c=>c.request<{id:string;expires_at:string}[]>('GET','/partner-compliance/handoffs/mine'));
 const open=useAction(async(id:string)=>{
  const result=await client.request<{url:string}>('POST','/partner-compliance/handoffs/'+id+'/open',{});
  window.location.assign(result.url);
 });
 return <div className="mx-auto max-w-xl space-y-4 p-4"><PageHeader title="Private verification"/>
  <p className="text-sm">Open your personal provider check. Each link can be opened once.</p>
  {(list.error||open.error)&&<Alert tone="red">{list.error||open.error}</Alert>}
  {list.data?.length===0&&<p className="text-sm">No verification links are waiting.</p>}
  {list.data?.map(h=><div key={h.id} className="flex items-center justify-between gap-2 rounded-xl border p-3">
   <span className="text-sm">Expires {new Date(h.expires_at).toLocaleString()}</span>
   <Button size="sm" loading={open.loading} onClick={()=>open.run(h.id)}>Open verification</Button></div>)}
  <Button variant="secondary" onClick={()=>window.history.back()}>Go back</Button>
 </div>;
}
