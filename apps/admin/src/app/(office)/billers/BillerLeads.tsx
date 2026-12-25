'use client';
import { useState } from 'react';
import { Alert, Button, Card, Field, Input, useApi, useAuth } from '@xtra/ui';

type Result = { title: string; url: string; description: string };
type Lead = { id: string; name: string; website: string | null; contact_email: string | null; search_results: Result[]; search_status: string; status: string; request_count: number; outreach_due_at: string; intro_sent_at: string | null };

export function BillerLeads() {
  const { client } = useAuth();
  const leads = useApi(c => c.request<Lead[]>('GET', '/biller-leads'));
  const [editing,setEditing] = useState<Lead|null>(null), [website,setWebsite] = useState(''), [email,setEmail] = useState('');
  const [busy,setBusy] = useState(false), [notice,setNotice] = useState('');
  function edit(lead: Lead) { setEditing(lead); setWebsite(lead.website??''); setEmail(lead.contact_email??''); setNotice(''); }
  async function save() {
    if (!editing) return;
    setBusy(true); setNotice('');
    try { await client.request('PUT',`/biller-leads/${editing.id}`,{website,contactEmail:email,status:'RESEARCHING'}); await leads.reload(); setEditing(null); setNotice('Verified contact saved.'); }
    catch (error) { setNotice(error instanceof Error?error.message:'Could not save this lead.'); }
    finally { setBusy(false); }
  }
  async function send(lead: Lead) {
    setBusy(true); setNotice('');
    try { await client.request('POST',`/biller-leads/${lead.id}/introduction`); await leads.reload(); setNotice(`Introduction accepted for delivery to ${lead.contact_email}.`); }
    catch (error) { setNotice(error instanceof Error?error.message:'Could not send the introduction.'); }
    finally { setBusy(false); }
  }
  return <Card className="space-y-3 p-4"><div><h2 className="font-bold">Customer-requested billers</h2><p className="text-xs text-muted">Sales outreach target: within 24 hours of the first request. Check the website and contact before sending an introduction. Customer references stay private.</p></div>
    {notice&&<Alert tone="blue">{notice}</Alert>}
    {!leads.data?.length?<p className="text-sm text-muted">No customer biller leads yet.</p>:<div className="divide-y divide-line">{leads.data.map(lead=><div key={lead.id} className="py-3"><div className="flex flex-wrap items-center justify-between gap-2"><div><b className="text-sm">{lead.name}</b><p className="text-xs text-muted">{lead.request_count} request(s) · {lead.status} · Outreach target {new Date(lead.outreach_due_at).toLocaleString('en-ZA')}</p></div><div className="flex gap-2"><Button size="sm" variant="secondary" onClick={()=>edit(lead)}>Verify contact</Button><Button size="sm" disabled={busy||!lead.contact_email||!!lead.intro_sent_at} onClick={()=>void send(lead)}>{lead.intro_sent_at?'Introduction sent':'Send introduction'}</Button></div></div>
      {lead.website&&<a href={lead.website} target="_blank" rel="noreferrer" className="text-xs font-semibold text-[#5c2394] underline">{lead.website}</a>}
      {!!lead.search_results?.length&&<details className="mt-1 text-xs"><summary className="cursor-pointer font-bold">Search evidence · {lead.search_results.length} results</summary><div className="mt-2 space-y-1">{lead.search_results.map(result=><a key={result.url} href={result.url} target="_blank" rel="noreferrer" className="block rounded-lg bg-purple-50 p-2"><b>{result.title}</b><span className="block truncate">{result.url}</span><span className="text-muted">{result.description}</span></a>)}</div></details>}
    </div>)}</div>}
    {editing&&<div className="space-y-2 rounded-xl border border-purple-200 bg-purple-50 p-3"><h3 className="font-bold">Verify {editing.name}</h3><Field label="Official HTTPS website"><Input value={website} onChange={event=>setWebsite(event.target.value)} /></Field><Field label="Contact email on the same domain"><Input value={email} onChange={event=>setEmail(event.target.value)} type="email" /></Field><div className="flex gap-2"><Button size="sm" variant="secondary" onClick={()=>setEditing(null)}>Cancel</Button><Button size="sm" loading={busy} onClick={()=>void save()}>Save verified contact</Button></div></div>}
  </Card>;
}
