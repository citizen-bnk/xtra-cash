'use client';
import { useState } from 'react';
import { Alert, Button, Card, Field, Input, useApi, useAuth } from '@xtra/ui';

type Lead = { id: string; name: string; website: string | null; contact_email: string | null; search_results: { title: string; url: string; description: string }[]; status: string; request_count: number; outreach_due_at: string; intro_sent_at: string | null };
export default function BillerPartnerLeads() {
  const { client } = useAuth();
  const leads = useApi(c=>c.request<Lead[]>('GET','/biller-leads'));
  const [selected,setSelected] = useState<Lead|null>(null), [website,setWebsite] = useState(''), [email,setEmail] = useState(''), [message,setMessage] = useState(''), [busy,setBusy] = useState(false);
  async function save() {
    if (!selected) return;
    setBusy(true); setMessage('');
    try { await client.request('PUT',`/biller-leads/${selected.id}`,{website,contactEmail:email,status:'RESEARCHING'}); await leads.reload(); setSelected(null); setMessage('Contact saved. You can send the introduction from this queue.'); }
    catch (error) { setMessage(error instanceof Error?error.message:'Could not save contact.'); }
    finally { setBusy(false); }
  }
  async function send(lead: Lead) {
    setBusy(true); setMessage('');
    try { await client.request('POST',`/biller-leads/${lead.id}/introduction`); await leads.reload(); setMessage('Introduction accepted for delivery. Follow up with the biller and record progress.'); }
    catch (error) { setMessage(error instanceof Error?error.message:'Could not send introduction.'); }
    finally { setBusy(false); }
  }
  return <div className="space-y-4"><div><h2 className="text-2xl font-bold">Biller partner leads</h2><p className="text-sm text-muted">Customer requests are queued for outreach within 24 hours. Verify the official contact before sending. Customer references are private.</p></div>{message&&<Alert tone="blue">{message}</Alert>}
    {!leads.data?.length?<Card>No biller requests yet.</Card>:leads.data.map(lead=><Card key={lead.id} className="space-y-2"><div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-bold">{lead.name}</h3><p className="text-xs text-muted">{lead.request_count} requests · {lead.status} · Due {new Date(lead.outreach_due_at).toLocaleString('en-ZA')}</p></div><div className="flex gap-2"><Button variant="secondary" onClick={()=>{setSelected(lead);setWebsite(lead.website??'');setEmail(lead.contact_email??'');}}>Verify contact</Button><Button disabled={busy||!lead.contact_email||!!lead.intro_sent_at} onClick={()=>void send(lead)}>{lead.intro_sent_at?'Introduction sent':'Send introduction'}</Button></div></div>{lead.website&&<a href={lead.website} target="_blank" rel="noreferrer" className="text-xs text-brand-purple underline">{lead.website}</a>}{!!lead.search_results?.length&&<details className="text-xs"><summary className="cursor-pointer">Search results</summary>{lead.search_results.map(result=><a key={result.url} href={result.url} target="_blank" rel="noreferrer" className="block truncate py-1 text-brand-purple underline">{result.title} · {result.url}</a>)}</details>}</Card>)}
    {selected&&<Card className="space-y-3"><h3 className="font-bold">Verify {selected.name}</h3><Field label="Official HTTPS website"><Input value={website} onChange={event=>setWebsite(event.target.value)}/></Field><Field label="Contact email on the same domain"><Input type="email" value={email} onChange={event=>setEmail(event.target.value)}/></Field><div className="flex gap-2"><Button variant="secondary" onClick={()=>setSelected(null)}>Cancel</Button><Button loading={busy} onClick={()=>void save()}>Save contact</Button></div></Card>}
  </div>;
}
