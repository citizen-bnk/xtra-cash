'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Alert, Button, Card, Field, Input } from '@xtra/ui';

const next = '/lender/accreditation';
const fields = [
  { key:'firstName', label:'What is your first name?', autocomplete:'given-name' },
  { key:'lastName', label:'What is your last name?', autocomplete:'family-name' },
  { key:'password', label:'Choose a password of at least 12 characters.', autocomplete:'new-password' },
] as const;
async function request(path:string, data:object, signal?:AbortSignal) {
  const res=await fetch('/api/lender-onboarding/'+path,{ method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data),cache:'no-store',signal });
  const json=await res.json();
  if (!res.ok) throw new Error(typeof json.message==='string' ? json.message : 'Check your details or ask XTRA-CASH for a new invitation.');
  return json;
}

export default function Registration() {
  const [token,setToken]=useState('');
  const [name,setName]=useState('');
  const [step,setStep]=useState(0);
  const [form,setForm]=useState({ firstName:'',lastName:'',password:'' });
  const [consent,setConsent]=useState(false);
  const [busy,setBusy]=useState(false);
  const [complete,setComplete]=useState(false);
  const [error,setError]=useState('');
  useEffect(()=>{
    const invite=new URLSearchParams(location.hash.slice(1)).get('invite') ?? '';
    if (!invite) { setError('Open the complete invitation link in your email.'); return; }
    const controller=new AbortController();
    setToken(invite);
    request('open',{ token:invite },controller.signal).then(result=>setName(result.name)).catch(e=>{if(!controller.signal.aborted)setError(e.message);});
    return ()=>controller.abort();
  },[]);
  const field=fields[step];
  async function claim() {
    setBusy(true);setError('');
    try {
      await request('claim',{token,...form,consent});
      setComplete(true);setForm({firstName:'',lastName:'',password:''});setToken('');
      history.replaceState(null,'',location.pathname);
    } catch(e) {setError(e instanceof Error ? e.message : 'Registration could not be completed.');}
    finally {setBusy(false);}
  }
  return <main className="min-h-screen bg-[#f9f4fc] px-4 py-10"><div className="mx-auto max-w-lg space-y-4">
    <header className="rounded-3xl bg-[#5c2394] p-6 text-white">
      <img src="/brand/lockup-white.png" className="mb-4 w-36" alt="XTRA-CASH" />
      <h1 className="text-2xl font-bold">Register as a lender</h1>
      {name && <p className="mt-2">{name}</p>}
    </header>
    <Card className="space-y-4">
      {error && <Alert tone="red">{error}</Alert>}
      {complete ? <div className="space-y-4"><p>Your lender account is ready. Sign in with the email address that received the invitation.</p>
        <Link className="font-semibold text-brand-purple underline" href={'/login?next='+encodeURIComponent(next)}>Sign in and upload documents</Link></div>
        : !name ? !error && <p role="status">Opening invitation…</p>
        : field ? <form key={field.key} className="space-y-4" onSubmit={event=>{event.preventDefault();setStep(step+1);}}>
          <Field label={field.label}><Input required type={field.key==='password'?'password':'text'} minLength={field.key==='password'?12:2} maxLength={field.key==='password'?72:80}
            autoComplete={field.autocomplete} value={form[field.key]} onChange={e=>setForm({...form,[field.key]:e.target.value})}/></Field>
          <div className="flex gap-2"><Button type="submit">Continue</Button>
          {step>0&&<Button type="button" variant="secondary" onClick={()=>setStep(step-1)}>Back</Button>}</div>
        </form> : <div className="space-y-3">
          <p>You are setting up an account for {form.firstName} {form.lastName}. XTRA-CASH uses your details and documents to manage lender accreditation, security and account support.</p>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>
          I am authorised to represent this lender and agree to create an XTRA-CASH lender account.</label>
          <div className="flex gap-2"><Button loading={busy} disabled={!consent} onClick={()=>void claim()}>Create my account</Button>
          <Button variant="secondary" disabled={busy} onClick={()=>setStep(step-1)}>Back</Button></div>
        </div>}
    </Card>
  </div></main>;
}
