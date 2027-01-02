'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Logo } from '@xtra/ui';

export default function EnquiryForm() {
  const [busy,setBusy]=useState(false);
  const [done,setDone]=useState(false);
  const [error,setError]=useState('');
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError('');
    const data=new FormData(event.currentTarget);
    const campaign=new URLSearchParams(window.location.search);
    try {
      const response=await fetch('/api/payday/enquiries',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
        businessName:data.get('businessName'),contactName:data.get('contactName'),contactEmail:data.get('contactEmail'),
        contactPhone:data.get('contactPhone')||undefined,employeeRange:data.get('employeeRange')||undefined,
        interest:data.get('interest'),consent:data.get('consent')==='on',website:data.get('website')||undefined,
        source:campaign.get('utm_source')||undefined,campaign:campaign.get('utm_campaign')||undefined,
      })});
      if (!response.ok) throw new Error('We could not save your enquiry. Please try again.');
      setDone(true);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Please try again.'); }
    finally { setBusy(false); }
  }
  return <main className="min-h-screen bg-[#f8f3fc] px-4 py-8 text-[#210b38] sm:py-14">
    <div className="mx-auto max-w-xl"><Link href="/" className="inline-flex" aria-label="XTRA-CASH home"><Logo /></Link>
      <div className="mt-8 rounded-3xl bg-white p-6 shadow-xl shadow-purple-950/10 sm:p-9">
        <p className="text-sm font-bold uppercase tracking-widest text-[#8b16bd]">For employers</p>
        <h1 className="mt-2 text-3xl font-black">Start with XTRA-Payday</h1>
        <p className="mt-2 text-sm text-[#584a65]">Tell us about your business. We’ll contact you about payroll and employee services.</p>
        {done ? <div role="status" className="mt-8 rounded-2xl bg-green-50 p-5 text-green-950"><b>Enquiry received.</b><p className="mt-1 text-sm">Our team will contact you using the details provided.</p></div> :
          <form className="mt-7 space-y-4" onSubmit={submit}>
            <label className="block text-sm font-semibold">Business name<input name="businessName" required minLength={2} maxLength={160} className="mt-1 w-full rounded-xl border border-[#d9cbe3] p-3" /></label>
            <label className="block text-sm font-semibold">Your name<input name="contactName" required minLength={2} maxLength={120} className="mt-1 w-full rounded-xl border border-[#d9cbe3] p-3" /></label>
            <label className="block text-sm font-semibold">Work email<input name="contactEmail" type="email" required className="mt-1 w-full rounded-xl border border-[#d9cbe3] p-3" /></label>
            <label className="block text-sm font-semibold">Phone (optional)<input name="contactPhone" type="tel" maxLength={30} className="mt-1 w-full rounded-xl border border-[#d9cbe3] p-3" /></label>
            <div className="grid gap-4 sm:grid-cols-2"><label className="block text-sm font-semibold">Team size<select name="employeeRange" defaultValue="" className="mt-1 w-full rounded-xl border border-[#d9cbe3] p-3"><option value="">Select</option><option value="1-10">1–10</option><option value="11-50">11–50</option><option value="51-200">51–200</option><option value="201+">201+</option></select></label>
              <label className="block text-sm font-semibold">Interested in<select name="interest" defaultValue="BOTH" className="mt-1 w-full rounded-xl border border-[#d9cbe3] p-3"><option value="BOTH">Payroll &amp; employee services</option><option value="PAYROLL">Payroll</option><option value="SALARY_ADVANCE">Employee services</option></select></label></div>
            <input name="website" tabIndex={-1} autoComplete="off" className="absolute -left-[9999px]" aria-hidden="true" />
            <label className="flex gap-3 text-sm"><input name="consent" type="checkbox" required className="mt-1" /><span>I agree to be contacted about this enquiry. See our <Link href="/privacy" className="underline">privacy information</Link>.</span></label>
            {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
            <button disabled={busy} className="w-full rounded-full bg-gradient-to-r from-[#7500c5] to-[#df0875] px-5 py-3 font-bold text-white disabled:opacity-60">{busy?'Sending…':'Send enquiry'}</button>
          </form>}
      </div></div>
  </main>;
}
