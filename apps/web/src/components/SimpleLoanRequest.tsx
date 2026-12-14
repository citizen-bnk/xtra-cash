'use client';
import Image from 'next/image';
import { useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, BadgeCheck, CalendarDays, Check, Fingerprint } from 'lucide-react';
import { EMPLOYMENT_LABELS, EmploymentStatus, formatZAR, parseSaId, PROVINCES } from '@xtra/shared';
import { Alert, Button, Card, Field, Input, MoneyInput, Select, useAuth } from '@xtra/ui';
import { LoanAmountSlider, LoanTermSlider } from './LoanSliders';
import { LoanDocumentsStep } from './LoanDocumentsStep';
import { SaIdDetails } from './SaIdDetails';

type Phase = 'REQUEST' | 'IDENTITY' | 'BANK' | 'SUMMARY';
const shortRepaymentChoices: { days: 1 | 7 | 30; label: string }[] = [
  { days: 1, label: 'Tomorrow' }, { days: 7, label: 'Next week' }, { days: 30, label: 'Next month' },
];
type Check = { id: string; result?: { steps?: { pillar: 'ID' | 'RISK' | 'INCOME' | 'FRAUD'; status: string }[] }; steps?: { pillar: 'ID' | 'RISK' | 'INCOME' | 'FRAUD'; status: string }[] };
const primary = 'w-full bg-gradient-to-r from-[#8c00cf] to-[#d91f63] text-white hover:brightness-105';

function shortRepaymentDate(days: number, from = new Date()) {
  const date = new Date(from); date.setDate(date.getDate() + days);
  return new Intl.DateTimeFormat('en-ZA', { day: 'numeric', month: 'short', year: 'numeric' }).format(date);
}

export function SimpleLoanRequest({ onSubmitted, initialAmountCents = 500000, initialRepaymentDays }: { onSubmitted: (applicationId: string) => void; initialAmountCents?: number; initialRepaymentDays?: 1 | 7 | 30 }) {
  const { client, me, refreshMe } = useAuth();
  const needsProfile = !me?.kyc;
  const [phase, setPhase] = useState<Phase>(initialRepaymentDays ? needsProfile ? 'IDENTITY' : 'BANK' : 'REQUEST');
  const [amount, setAmount] = useState<number | null>(initialAmountCents), [term, setTerm] = useState(initialRepaymentDays ? 1 : 3);
  const [repaymentDays, setRepaymentDays] = useState<1 | 7 | 30 | undefined>(initialRepaymentDays);
  const [standardTerms, setStandardTerms] = useState(false);
  const [idNumber, setIdNumber] = useState('');
  const [province, setProvince] = useState(''), [employment, setEmployment] = useState<EmploymentStatus | ''>('');
  const [income, setIncome] = useState<number | null>(null), [expenses, setExpenses] = useState<number | null>(null);
  const [consent, setConsent] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const idempotencyKey = useRef(crypto.randomUUID());
  const heading = (n: number, title: string, subtitle: string) => <div><p className="text-xs font-bold uppercase tracking-[.15em] text-brand-purple">Step {n} of 4</p><h3 className="mt-1 text-xl font-bold">{title}</h3><p className="mt-1 text-sm text-muted">{subtitle}</p></div>;
  const back = (to: Phase) => <button type="button" onClick={() => setPhase(to)} className="inline-flex items-center gap-1 text-sm font-semibold text-brand-purple"><ArrowLeft className="h-4 w-4" /> Back</button>;

  async function saveIdentity() {
    setError('');
    if (!needsProfile) { setPhase('BANK'); return; }
    const parsed = parseSaId(idNumber);
    if (!parsed.valid) { setError(parsed.reason || 'Enter a valid South African ID number.'); return; }
    if (!province || !employment || !income || expenses === null || !consent) { setError('Complete your details and agree to the credit check.'); return; }
    setBusy(true);
    try {
      await client.consumer.submitKyc({ idNumber, province, employmentStatus: employment, monthlyIncomeCents: income, monthlyExpensesCents: expenses, consentCreditCheck: true });
      await refreshMe(); setPhase('BANK');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save your details'); }
    finally { setBusy(false); }
  }
  async function submit() {
    if (!amount || !consent) return;
    setBusy(true); setError('');
    try {
      const check = await client.request<Check>('POST', '/personal-loans/vault/application-validations', { amountCents: amount, termMonths: term });
      const steps = check.result?.steps ?? check.steps ?? [];
      const responses = (['ID', 'RISK', 'INCOME', 'FRAUD'] as const).map(pillar => ({ pillar, disposition: steps.find(step => step.pillar === pillar)?.status === 'VERIFIED' || steps.find(step => step.pillar === pillar)?.status === 'CALCULATED' ? 'CONFIRMED' : 'SKIPPED' }));
      await client.request('PUT', `/personal-loans/vault/application-validations/${check.id}`, { responses });
      const application = await client.request<{ id: string }>('POST', '/personal-loans/applications', { amountCents: amount, termMonths: term, ...(repaymentDays ? { repaymentDays } : {}), consent: true, routingConsent: true, idempotencyKey: idempotencyKey.current, vaultValidationId: check.id });
      onSubmitted(application.id);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not submit your loan request'); }
    finally { setBusy(false); }
  }
  return <div className="xc-loan-step space-y-5">
    {phase === 'REQUEST' && <><div className="relative flex min-h-28 items-center overflow-hidden rounded-2xl bg-gradient-to-r from-[#32144e] via-[#7511aa] to-[#d91f63] px-4 py-3 text-white"><div className="relative z-10 max-w-[68%]"><p className="text-[10px] font-bold uppercase tracking-[.15em] text-white/75">Personal loan</p><h3 className="mt-1 text-lg font-bold leading-tight text-white">Get the money you need.</h3><p className="mt-1 text-xs text-white/85">Choose an amount and payback date.</p></div><Image src="/brand/photo/customer-loan.png" alt="" aria-hidden width={240} height={160} className="absolute -right-2 bottom-0 h-28 w-36 object-contain object-bottom" /></div><Card className="space-y-4 border-[#e8d9f3] bg-gradient-to-br from-white via-[#fffaff] to-[#f2e8fb] p-4 sm:p-5"><LoanAmountSlider amount={amount} onChange={setAmount} /><div className="flex items-center justify-between gap-2"><h3 className="text-sm font-extrabold text-[#1b1030]">When will you pay it back?</h3><button type="button" aria-label={standardTerms ? 'Use a short repayment option' : 'Choose another repayment period'} onClick={() => { setStandardTerms(value => !value); setRepaymentDays(undefined); }} className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl border ${standardTerms ? 'border-[#7100ad] bg-[#f3e7f8] text-[#7100ad]' : 'border-[#e5d5ef] bg-white text-[#7100ad]'}`}><CalendarDays size={18} /></button></div>{standardTerms ? <LoanTermSlider term={term} onChange={setTerm} /> : <><div className="grid grid-cols-3 gap-2">{shortRepaymentChoices.map(option => { const selected = repaymentDays === option.days; return <button type="button" key={option.days} aria-pressed={selected} onClick={() => { setRepaymentDays(option.days); setTerm(1); }} className={`min-h-12 rounded-xl border px-2 py-2 text-xs font-bold transition ${selected ? 'border-[#7100ad] bg-[#7100ad] text-white shadow-sm' : 'border-[#eadcf3] bg-white text-[#3c2455]'}`}><span className="block">{option.label}</span><span className={`mt-0.5 block text-[10px] ${selected ? 'text-white/85' : 'text-muted'}`}>{shortRepaymentDate(option.days)}</span></button>; })}</div></>}{repaymentDays && !standardTerms && <p className="rounded-xl bg-[#f3eef7] px-3 py-2 text-xs text-[#675975]">Estimated repayment date <strong className="text-[#352044]">{shortRepaymentDate(repaymentDays)}</strong></p>}</Card>{error && <Alert tone="red">{error}</Alert>}<Button className={repaymentDays && !standardTerms ? 'w-full bg-gradient-to-r from-emerald-600 to-green-500 text-white hover:brightness-105' : primary} disabled={!amount || (!standardTerms && !repaymentDays)} onClick={() => setPhase('IDENTITY')}>{repaymentDays && !standardTerms ? <><Check className="h-4 w-4" /> Get {formatZAR(amount ?? 0, { decimals: false })}</> : <>Continue <ArrowRight className="h-4 w-4" /></>}</Button></>}
    {phase === 'IDENTITY' && <>{back('REQUEST')}{heading(2, 'Confirm your details', 'We use these details to check if you may qualify.')}<Card className="space-y-4 border-[#e8d9f3] bg-white p-4">{needsProfile ? <><Field label="South African ID number"><Input inputMode="numeric" autoComplete="off" maxLength={13} value={idNumber} onChange={e => setIdNumber(e.target.value.replace(/\D/g, '').slice(0, 13))} placeholder="13 digit ID number" /></Field><SaIdDetails value={idNumber} /><div className="grid gap-3 sm:grid-cols-2"><Field label="Province"><Select value={province} onChange={e => setProvince(e.target.value)}><option value="">Choose province</option>{PROVINCES.map(p => <option key={p}>{p}</option>)}</Select></Field><Field label="Employment"><Select value={employment} onChange={e => setEmployment(e.target.value as EmploymentStatus)}><option value="">Choose employment</option>{Object.entries(EMPLOYMENT_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select></Field></div><div className="grid gap-3 sm:grid-cols-2"><Field label="Monthly income after tax"><MoneyInput cents={income} onCents={setIncome} /></Field><Field label="Monthly expenses"><MoneyInput cents={expenses} onCents={setExpenses} /></Field></div></> : <div className="flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-xl bg-[#f3e7f8] text-brand-purple"><Fingerprint className="h-6 w-6" /></span><div><p className="text-sm font-semibold">ID ending {me.kyc!.idNumber.slice(-4)}</p><p className="text-xs text-muted">Saved to your XTRA-CASH profile</p></div><BadgeCheck className="ml-auto h-5 w-5 text-green-600" /></div>}</Card>{needsProfile && <label className={`flex cursor-pointer items-start gap-3 rounded-2xl border-2 p-4 text-sm transition-colors ${consent ? 'border-violet-600 bg-violet-50' : 'border-violet-300 bg-white hover:border-violet-500'}`}><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} aria-required="true" className="mt-0.5 h-6 w-6 shrink-0 cursor-pointer appearance-auto accent-violet-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-700" /><span><b className="block text-ink">Credit report consent</b><span className="mt-1 block leading-relaxed text-ink/80">I consent to a credit check to assess my loan request. Saving these details does not mean my identity or loan is approved.</span></span></label>}{error && <Alert tone="red">{error}</Alert>}<Button className={primary} disabled={needsProfile && !consent} loading={busy} onClick={() => void saveIdentity()}>Continue <ArrowRight className="h-4 w-4" /></Button></>}
    {phase === 'BANK' && <LoanDocumentsStep onBack={() => setPhase('IDENTITY')} onContinue={() => setPhase('SUMMARY')} busy={busy} />}
    {phase === 'SUMMARY' && <>{back('BANK')}{heading(4, 'Review your request', 'A lender will assess your request and may send you an offer.')}<Card className="overflow-hidden border-[#e8d9f3] p-0"><div className="bg-gradient-to-r from-[#5c2394] via-[#a617d3] to-[#d91f63] px-4 py-3 text-white"><p className="text-xs text-white/75">Requested amount</p><p className="text-2xl font-black">{formatZAR(amount ?? 0)}</p></div><div className="flex justify-between px-4 py-3 text-sm"><span className="text-muted">{repaymentDays ? 'Estimated repayment date' : 'Repayment period'}</span><b>{repaymentDays ? shortRepaymentDate(repaymentDays) : `${term} ${term === 1 ? 'month' : 'months'}`}</b></div></Card>{repaymentDays && <p className="text-xs text-muted">The final due date is calculated from the date your loan is funded.</p>}<p className="text-xs leading-relaxed text-muted">We use your profile and bank statements to evaluate whether you may qualify. Interest, fees and repayments are shown in any lender offer before you decide.</p><label className={`flex cursor-pointer items-start gap-3 rounded-2xl border-2 p-4 text-sm transition-colors ${consent ? 'border-violet-600 bg-violet-50' : 'border-violet-300 bg-white hover:border-violet-500'}`}><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} aria-required="true" className="mt-0.5 h-6 w-6 shrink-0 cursor-pointer appearance-auto accent-violet-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-700" /><span><b className="block text-ink">Confirm and submit</b><span className="mt-1 block leading-relaxed text-ink/80">I confirm my request is accurate and consent to XTRA-CASH sharing the information needed for assessment with active accredited lenders.</span></span></label>{error && <Alert tone="red">{error}</Alert>}<Button className={primary} disabled={!consent} loading={busy} onClick={() => void submit()}>Submit loan request <ArrowRight className="h-4 w-4" /></Button></>}
  </div>;
}

