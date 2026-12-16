'use client';
import { useState } from 'react';
import { Download, FileCheck2 } from 'lucide-react';
import { Alert, Badge, Button, Card, useAction, useApi, useAuth, useToast } from '@xtra/ui';

type Agreement={id:string;agreement_type:string;title:string;version:string;terms:string;legal_approval_ref:string;acceptance_id:string|null;digest:string;signature_name:string;accepted_at:string|null;downloads:number;signatory:string;accepted:boolean;lenderId:string};
export function PlatformAgreements(){
  const {client}=useAuth();const toast=useToast();const list=useApi(c=>c.request<Agreement[]>('GET','/lender/legal-agreements'),[]);const [checks,setChecks]=useState<Record<string,boolean>>({});
  const accept=useAction(async(row:Agreement)=>{await client.request('POST',`/lender/legal-agreements/${row.id}/accept`,{accepted:true});await list.reload();toast('Agreement signed and saved to your lender profile.');});
  const download=useAction(async(row:Agreement)=>{if(!row.acceptance_id)throw new Error('Sign the agreement before downloading the signed copy.');const blob=await client.blob(`/lender/legal-agreements/acceptances/${row.acceptance_id}/pdf`);const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=`${row.title.replace(/[^a-z0-9]+/gi,'-')}-${row.version}-signed.pdf`;a.click();setTimeout(()=>URL.revokeObjectURL(url),60_000);await list.reload();});
  if(list.error)return <Alert tone="red">{list.error}</Alert>;
  if(!list.data)return null;
  if(!list.data.length)return null;
  return <Card className="space-y-3"><div className="flex items-center gap-2"><FileCheck2 className="text-violet-700" size={19}/><div><h2 className="font-bold">Platform agreements</h2><p className="text-xs text-muted">Active agreements for your lender profile.</p></div></div>
    {list.data.map(row=><div key={row.id} className="space-y-3 rounded-xl border border-line p-3"><div className="flex flex-wrap items-center gap-2"><div className="min-w-0 flex-1"><b>{row.title}</b><p className="text-xs text-muted">{row.agreement_type.replaceAll('_',' ')} · version {row.version} · legal ref {row.legal_approval_ref}</p></div><Badge tone={row.accepted?'green':'amber'}>{row.accepted?'Signed':'Review'}</Badge></div>
      <details className="rounded-lg bg-surface p-3"><summary className="cursor-pointer text-sm font-semibold">Read agreement</summary><div className="mt-3 max-h-72 overflow-auto whitespace-pre-wrap text-sm">{row.terms}</div><p className="mt-2 text-xs text-muted">Prepared for {row.signatory}. Digest {row.digest}</p></details>
      {!row.accepted?<><label className="flex items-start gap-2 text-sm"><input className="mt-0.5 h-4 w-4 accent-violet-700" type="checkbox" checked={!!checks[row.id]} onChange={e=>setChecks(v=>({...v,[row.id]:e.target.checked}))}/><span>I am authorised to sign for {row.signatory}, have reviewed this exact agreement, and agree to sign electronically.</span></label><Button size="sm" disabled={!checks[row.id]} loading={accept.loading} onClick={()=>accept.run(row)}>Agree & sign</Button></>:<div className="flex flex-wrap items-center gap-2"><span className="text-xs text-muted">Signed {row.accepted_at?new Date(row.accepted_at).toLocaleString('en-ZA'):''} · {row.downloads} downloads</span><Button size="sm" variant="secondary" loading={download.loading} onClick={()=>download.run(row)}><Download size={14} className="mr-1"/>Download signed PDF</Button></div>}
    </div>)}
    {accept.error&&<Alert tone="red">{accept.error}</Alert>}{download.error&&<Alert tone="red">{download.error}</Alert>}
  </Card>;
}
