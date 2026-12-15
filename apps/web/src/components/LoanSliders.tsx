'use client';
import { useEffect, useState } from 'react';
import { MapPin } from 'lucide-react';
import { formatZAR } from '@xtra/shared';
import { Field, useAuth } from '@xtra/ui';

const rangeClass = 'h-11 w-full cursor-pointer accent-brand-purple focus-visible:rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-purple';
type Limits = { province: string | null; availableCents: number; minCents: number; maxCents: number; stepCents: number };

export function LoanAmountSlider({ amount, onChange }: { amount: number | null; onChange: (cents: number) => void }) {
  const { client } = useAuth();
  const [limits, setLimits] = useState<Limits | null>(null);
  const [message, setMessage] = useState('');
  const [locating, setLocating] = useState(false);
  useEffect(() => {
    let active = true;
    client.request<Limits>('GET', '/personal-loans/amount-limits').then(result => {
      if (active) { setLimits(result); onChange(Math.min(result.maxCents, Math.max(result.minCents, amount ?? result.minCents))); }
    }).catch(() => { if (active) { setMessage('Loan limits could not be loaded. Reopen the application to retry.'); onChange(0); } });
    return () => { active = false; };
  }, [client]); // Load once when the application opens.
  function locate() {
    if (!navigator.geolocation) { setMessage('Location is unavailable on this device. Your profile province will be used.'); return; }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(async position => {
      try {
        const result = await client.request<Limits>('POST', '/personal-loans/amount-limits/location', { latitude: position.coords.latitude, longitude: position.coords.longitude });
        setLimits(result); onChange(Math.min(result.maxCents, Math.max(result.minCents, amount ?? result.minCents)));
        setMessage(result.province ? '' : 'Province could not be identified. Update your profile.');
      } catch { setMessage('Location could not be checked. Your profile province will be used.'); }
      finally { setLocating(false); }
    }, () => { setLocating(false); setMessage('Location was unavailable. Your profile province will be used.'); }, { timeout: 10000, maximumAge: 60000 });
  }
  const clamp = (value: number) => Math.min(limits!.maxCents, Math.max(limits!.minCents, value));
  const value = limits ? clamp(amount ?? limits.minCents) : 0;
  return <Field label="Loan amount">
    {limits && limits.maxCents > 0 ? <>
      <output className="block font-display text-3xl font-bold tabular-nums text-brand-purple">{formatZAR(value, { decimals: false })}</output>
      <input type="range" aria-label="Loan amount" aria-valuetext={formatZAR(value)} min={limits.minCents} max={limits.maxCents} step="any" value={value}
        onChange={e => { const raw=Number(e.target.value); onChange(raw >= limits.maxCents ? limits.maxCents : clamp(limits.minCents + Math.round((raw-limits.minCents)/limits.stepCents)*limits.stepCents)); }}
        onKeyDown={e => { const d=['ArrowRight','ArrowUp'].includes(e.key)?1:['ArrowLeft','ArrowDown'].includes(e.key)?-1:0; if(d){e.preventDefault();onChange(clamp(value+d*limits.stepCents));} }} className={rangeClass}/>
      <span className="flex justify-between text-xs text-muted"><span>{formatZAR(limits.minCents,{decimals:false})}</span><span>{formatZAR(limits.maxCents,{decimals:false})}</span></span>
    </> : <p className="text-sm text-muted">{limits ? 'No lender funds available for this province yet.' : 'Loading available limits…'}</p>}
    <div className="flex items-center justify-between gap-2 text-xs text-muted"><span>{limits?.province ?? 'Province needed'}</span><button type="button" disabled={locating} onClick={locate} className="inline-flex items-center gap-1 font-semibold text-brand-purple"><MapPin size={14}/>{locating?'Locating…':'Use location'}</button></div>
    {message && <p className="text-xs text-muted">{message}</p>}
  </Field>;
}
export function LoanTermSlider({ term, onChange }: { term: number; onChange: (months: number) => void }) {
  return <Field label="Loan period in months"><output className="block font-display text-3xl font-bold tabular-nums text-brand-purple">{term} {term === 1 ? 'month' : 'months'}</output><input type="range" aria-label="Loan period in months" min={1} max={24} step={1} value={term} onChange={e => onChange(Number(e.target.value))} className={rangeClass}/><span className="flex justify-between text-xs text-muted"><span>1 month</span><span>24 months</span></span></Field>;
}
