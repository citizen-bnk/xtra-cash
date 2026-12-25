'use client';
import { useState } from 'react';
import { Search, Send } from 'lucide-react';
import { Alert, Button, Card, Field, Input, useApi, useAuth } from '@xtra/ui';

type Result = { title: string; url: string; description: string; contactEmail?: string | null; contactPhone?: string | null };
type Request = { id: string; biller: string; website: string | null; account_reference_masked: string; status: string; lead_status: string; search_status: string; outreach_due_at: string; intro_sent_at: string | null };

export function BillerDiscovery() {
  const { client } = useAuth();
  const requests = useApi(c => c.request<Request[]>('GET', '/bill-payments/requests'));
  const [name,setName] = useState(''), [reference,setReference] = useState(''), [amount,setAmount] = useState('');
  const [results,setResults] = useState<Result[]>([]), [selectedWebsite,setSelectedWebsite] = useState('');
  const [searchStatus,setSearchStatus] = useState(''), [busy,setBusy] = useState(false), [message,setMessage] = useState('');
  async function search() {
    setBusy(true); setMessage(''); setSelectedWebsite('');
    try { const result = await client.request<{ results: Result[]; status: string }>('POST','/bill-payments/search',{name}); setResults(result.results); setSearchStatus(result.status); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Search could not be completed.'); }
    finally { setBusy(false); }
  }
  async function submit() {
    setBusy(true); setMessage('');
    try {
      const estimatedAmountCents = amount ? Math.round(Number(amount.replace(/[R,\s]/gi,''))*100) : undefined;
      await client.request('POST','/bill-payments/requests',{name,accountReference:reference,estimatedAmountCents,selectedWebsite:selectedWebsite||undefined});
      setMessage('Your biller request is recorded. We aim to start outreach within 24 hours. No payment was taken.');
      setName(''); setReference(''); setAmount(''); setResults([]); setSelectedWebsite(''); setSearchStatus('');
      await requests.reload();
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not record this biller.'); }
    finally { setBusy(false); }
  }
  return <div className="space-y-3">
    <Card className="space-y-3 p-4">
      <div><h2 className="font-bold text-[#32144e]">Can't find your biller?</h2><p className="text-sm text-muted">Tell us who you need to pay. We’ll research the biller and start partner outreach within 24 hours. Payment opens after a secure connection and bill amount are confirmed.</p></div>
      <Field label="Biller name"><Input value={name} onChange={event=>{setName(event.target.value);setResults([]);setSelectedWebsite('');}} placeholder="Name on your invoice" /></Field>
      <Button variant="secondary" disabled={name.trim().length<3||busy} onClick={()=>void search()}><Search size={15}/> Search biller</Button>
      {results.length>0&&<div className="space-y-2"><p className="text-xs font-bold text-[#32144e]">Possible matches · check the name and website on your invoice</p>{results.map(result=><label key={result.url} className="flex cursor-pointer gap-2 rounded-xl border border-line p-2 text-sm"><input type="radio" name="biller-result" checked={selectedWebsite===result.url} onChange={()=>setSelectedWebsite(result.url)}/><span className="min-w-0"><b className="block truncate">{result.title}</b><span className="block truncate text-xs text-[#5c2394]">{result.url}</span><span className="block text-xs text-muted">{result.description}</span>{(result.contactEmail||result.contactPhone)&&<span className="block text-xs text-muted">Public contact: {[result.contactEmail,result.contactPhone].filter(Boolean).join(' · ')}</span>}</span></label>)}</div>}
      {searchStatus==='UNAVAILABLE'&&<Alert tone="amber">Online search is temporarily unavailable. You can still submit the biller name and reference for our team to research.</Alert>}
      {searchStatus==='COMPLETE'&&!results.length&&<Alert tone="blue">No clear online match was found. Our team will check the biller manually.</Alert>}
      <Field label="Your bill reference"><Input value={reference} onChange={event=>setReference(event.target.value)} placeholder="Reference on your invoice" autoComplete="off" /></Field>
      <Field label="Amount on your invoice, if known (R)"><Input value={amount} onChange={event=>setAmount(event.target.value)} inputMode="decimal" placeholder="Optional" /></Field>
      <p className="text-xs text-muted">This records a payment request only. We will confirm the biller, amount and payment method before any funds move.</p>
      <Button disabled={busy||name.trim().length<3||reference.trim().length<4||!!amount&&(!Number.isFinite(Number(amount))||Number(amount)<1)} onClick={()=>void submit()}><Send size={15}/> Track this biller</Button>
      {message&&<Alert tone="blue">{message}</Alert>}
    </Card>
    {!!requests.data?.length&&<Card className="p-4"><h2 className="font-bold text-[#32144e]">Your biller requests</h2><div className="mt-2 divide-y divide-line">{requests.data.map(request=><div key={request.id} className="py-3 text-sm"><div className="flex justify-between gap-2"><b>{request.biller}</b><span className="text-xs font-bold text-[#5c2394]">{request.lead_status==='CONTACTED'?'Contacted':request.lead_status==='CONNECTED'?'Connecting':'Researching'}</span></div><p className="text-xs text-muted">Reference {request.account_reference_masked} · Outreach target {new Date(request.outreach_due_at).toLocaleString('en-ZA')}</p><p className="mt-1 text-xs text-muted">{request.intro_sent_at?'We have contacted this biller. We’ll update you when invoice lookup and payment are ready.':'We’re checking the biller’s contact and payment requirements.'}</p></div>)}</div></Card>}
  </div>;
}
