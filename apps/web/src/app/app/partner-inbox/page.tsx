'use client';
import { PartnerChecklist, Alert, PageHeader, useApi } from '@xtra/ui';
export default function Page() {
 const cases=useApi(c=>c.request<{id:string;name:string}[]>('GET','/partner-compliance/mine'));
 return <div className="mx-auto max-w-3xl space-y-4 p-4"><PageHeader title="Partner inboxes"/>
  {cases.error&&<Alert tone="red">{cases.error}</Alert>}
  {cases.data?.length===0&&<p className="text-sm">No partner inboxes are linked to this account.</p>}
  {cases.data?.map(c=><PartnerChecklist key={c.id} entityKey={c.id}/>)}
 </div>;
}
