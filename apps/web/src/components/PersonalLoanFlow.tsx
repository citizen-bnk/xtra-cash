'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, FileCheck, LockKeyhole } from 'lucide-react';
import { ApiError, EMPLOYMENT_LABELS, EmploymentStatus, PROVINCES, formatZAR, parseSaId, type PersonalLoanApplication, type PersonalLoanInput, type PersonalLoanMatch } from '@xtra/shared';
import { Alert, Button, Card, Field, Input, Loading, MoneyInput, Select, StatusBadge, useApi, useAuth } from '@xtra/ui';
import { LoanAmountSlider, LoanTermSlider } from './LoanSliders';
import { SavedLoanDetails } from './SavedLoanDetails';
import { SaIdDetails } from './SaIdDetails';
import { conversationalMoney, conversationalTerm } from '@/lib/loan-conversation';
type Profile = { userId: string; firstName: string; lastName: string; identityType: 'ID' | 'PASSPORT'; identityNumber: string; identityStatus: string; dateOfBirth: string; province: string; employment: EmploymentStatus | ''; mobile: string; address: string; income: number | null; expenses: number | null; financialUpdatedAt: string | null; draftUpdatedAt?: string | null; draft: Partial<{ idempotencyKey: string; amount: number; term: number; purpose: string; income: number; expenses: number; identityType: 'ID' | 'PASSPORT'; identityNumber: string; dob: string; province: string; employment: EmploymentStatus; mobile: string; address: string }> };

const PURPOSES = ['Home & repairs', 'Education', 'Medical', 'Transport', 'Debt consolidation', 'Other'];
type Step = 'amount' | 'term' | 'purpose' | 'income' | 'expenses' | 'identity' | 'dob' | 'province' | 'employment' | 'mobile' | 'address' | 'identityDoc' | 'addressDoc' | 'review';
const QUESTIONS: Record<Step, string> = {
  amount: 'How much do you need?', term: 'Over how many months?', purpose: 'What is the loan for?', income: 'What is your monthly take-home income?', expenses: 'How much do you spend each month?', identity: 'What is your ID or passport number?', dob: 'What is your date of birth?', province: 'Which province do you live in?', employment: 'How do you earn your income?', mobile: 'What is your mobile number?', address: 'What is your residential address?', identityDoc: 'Upload your identity document', addressDoc: 'Upload your proof of address', review: 'Ready to send your application?',
};

export function PersonalLoanFlow({compact=false,onSubmitted}:{compact?:boolean;onSubmitted?:()=>void} = {}) {
  const { me, client } = useAuth();
  const routingPolicy=useApi(c=>c.request<{mode:string;geography:string}>('GET','/personal-loans/routing/policy'));
  const verification = useApi(c => c.consumer.personalVerification(), [me?.id]);
  const applications = useApi(c => c.consumer.personalApplications(), [me?.id]);
  const profile = useApi(c => c.request<Profile>('GET', '/me/service-profile'), [me?.id]);
  const [started, setStarted] = useState(false), [financialCurrent, setFinancialCurrent] = useState(false), [reuse, setReuse] = useState(true);
  const [skipped, setSkipped] = useState<Partial<Record<Step, boolean>>>({});
  const [mode, setMode] = useState<'chat' | 'form'>('chat'), [reply, setReply] = useState('');
  const [transcript, setTranscript] = useState<{ question: string; answer: string }[]>([]);
  const [draftError, setDraftError] = useState('');
  const [knownRequest, setKnownRequest] = useState<Partial<Record<Step, boolean>>>({});
  const saves = useRef(Promise.resolve());
  const submitting = useRef(false);
  const [amount, setAmount] = useState<number | null>(100000), [term, setTerm] = useState(6), [purpose, setPurpose] = useState('');
  const [income, setIncome] = useState<number | null>(null), [expenses, setExpenses] = useState<number | null>(null);
  const [identityType, setIdentityType] = useState<'ID' | 'PASSPORT'>('ID'), [identityNumber, setIdentityNumber] = useState(''), [dob, setDob] = useState('');
  const [province, setProvince] = useState(''), [employment, setEmployment] = useState<EmploymentStatus | ''>('');
  const [mobile, setMobile] = useState(''), [address, setAddress] = useState('');
  const [identityDoc, setIdentityDoc] = useState<File | null>(null), [addressDoc, setAddressDoc] = useState<File | null>(null);
  const [step, setStep] = useState(0), [consent, setConsent] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<PersonalLoanApplication | null>(null), [matches, setMatches] = useState<PersonalLoanMatch[] | null>(null), [matchReason, setMatchReason] = useState<string | null>(null);
  const key = useRef(''), question = useRef<HTMLHeadingElement>(null), initializedUserId = useRef(''), activeUserId = useRef('');
  activeUserId.current = me?.id ?? '';
  const needsDocuments = verification.data?.status === 'NOT_STARTED' || verification.data?.status === 'REJECTED';
  const allSteps: Step[] = ['amount', 'term', 'purpose', 'income', 'expenses', ...(needsDocuments ? ['identity', ...(identityType === 'PASSPORT' ? ['dob'] : []), 'province', 'employment', 'mobile', 'address', 'identityDoc', 'addressDoc'] as Step[] : []), 'review'];
  const steps = allSteps.filter(s => !skipped[s]);
  const current = steps[Math.min(step, steps.length - 1)];
  useEffect(() => { question.current?.focus(); setReply(''); }, [step]);
  useEffect(() => {
    if (!me || !profile.data || profile.data.userId !== me.id || initializedUserId.current === me.id) return;
    initializedUserId.current = me.id;
    setSaved(null); setMatches(null); setMatchReason(null); setTranscript([]); setSkipped({}); setStep(0); setStarted(false); setConsent(false); setIdentityDoc(null); setAddressDoc(null);
    key.current = profile.data.draft.idempotencyKey || crypto.randomUUID();
    const p = profile.data, d = p.draft;
    setIncome(d.income ?? p.income); setExpenses(d.expenses ?? p.expenses);
    setProvince(d.province || p.province); setEmployment(d.employment || p.employment); setMobile(d.mobile || p.mobile); setAddress(d.address || p.address);
    setIdentityType(p.identityNumber ? p.identityType : d.identityType || 'ID'); setIdentityNumber(p.identityNumber || d.identityNumber || ''); setDob(p.dateOfBirth || d.dob || '');
    if (d.amount) setAmount(d.amount); if (d.term) setTerm(d.term); if (d.purpose) setPurpose(d.purpose);
    setKnownRequest({ amount: !!d.amount, term: !!d.term, purpose: !!d.purpose?.trim() });
    try {
      const raw = sessionStorage.getItem('xtra-personal-request'), stored = JSON.parse(raw ?? 'null');
      const newer = !stored?.selectedAt || stored.selectedAt >= new Date(p.draftUpdatedAt || 0).getTime();
      if (stored && newer && stored.amountCents >= 50000 && stored.amountCents <= 10000000 && Number.isInteger(stored.termMonths) && stored.termMonths >= 1 && stored.termMonths <= 24) {
        setAmount(stored.amountCents); setTerm(stored.termMonths); setKnownRequest(s => ({ ...s, amount: true, term: true }));
        // Save the handoff before the summary so a reload never loses the selection.
        saves.current = client.request('PUT', '/me/service-profile/draft', { answers: { ...d, idempotencyKey: key.current, amount: stored.amountCents, term: stored.termMonths } }).then(() => { if (sessionStorage.getItem('xtra-personal-request') === raw) sessionStorage.removeItem('xtra-personal-request'); }).catch(() => setDraftError('Your selected amount and period have not saved yet. Keep this page open and retry.'));
      } else if (stored && !newer) sessionStorage.removeItem('xtra-personal-request');
    } catch { /* Keep the account draft if browser storage is unavailable. */ }

  }, [me, client, profile.data]);
  const answers = () => ({ idempotencyKey: key.current, amount, term, purpose, income, expenses, identityType, identityNumber, dob, province, employment, mobile, address });
  function persist(override: Record<string, unknown> = {}) {
    if (submitting.current) return;
    const userId = me?.id;
    if (!userId || activeUserId.current !== userId) return;
    const data = { ...answers(), ...override };
    saves.current = saves.current.catch(() => undefined).then(async () => { if (activeUserId.current !== userId) return; try { await client.request('PUT', '/me/service-profile/draft', { answers: data }); if (activeUserId.current === userId) setDraftError(''); } catch { if (activeUserId.current === userId) setDraftError('Your latest answers have not saved yet. Keep this page open and retry.'); } });
  }
  useEffect(() => {
    if (!started || saved || !initializedUserId.current) return;
    const timer = setTimeout(() => persist(), 800);
    return () => clearTimeout(timer);
    // A snapshot is queued in order; consent and uploaded file bytes are never stored as draft answers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [started, saved, amount, term, purpose, income, expenses, identityType, identityNumber, dob, province, employment, mobile, address]);
  function start() {
    const known: Partial<Record<Step, boolean>> = reuse ? { identity: identityType === 'ID' ? parseSaId(identityNumber).valid : /^[A-Z0-9]{6,20}$/.test(identityNumber), dob: !!dob, province: PROVINCES.includes(province as typeof PROVINCES[number]), employment: !!employment, mobile: /^(\+27|0)[6-8]\d{8}$/.test(mobile.replace(/\s/g, '')), address: address.trim().length >= 10, income: financialCurrent && income !== null && income > 0, expenses: financialCurrent && expenses !== null } : {};
    setSkipped({ ...known, ...(reuse ? knownRequest : {}) }); setStep(0); setStarted(true); persist();
  }
  function validateStep(current: Step = steps[Math.min(step, steps.length - 1)]) {
    if (current === 'amount' && (!amount || amount < 50000 || amount > 10000000)) return 'Enter an amount between R500 and R100,000.';
    if (current === 'term' && (!Number.isInteger(term) || term < 1 || term > 24)) return 'Choose a period from 1 to 24 months.';
    if (current === 'purpose' && !purpose.trim()) return 'Choose what the loan will be used for.';
    if (current === 'income' && (!income || income > 100000000)) return 'Enter your monthly income.';
    if (current === 'expenses' && (expenses === null || expenses < 0 || expenses > 100000000)) return 'Enter your monthly expenses, including other debt repayments.';
    if (current === 'identity' && (identityType === 'ID' ? !parseSaId(identityNumber).valid : !/^[A-Z0-9]{6,20}$/.test(identityNumber))) return 'Check your ID or passport number.';
    if (current === 'dob' && !dob) return 'Enter your date of birth.';
    if (current === 'province' && !province) return 'Choose your province.';
    if (current === 'employment' && !employment) return 'Choose your employment status.';
    if (current === 'mobile' && !/^(\+27|0)[6-8]\d{8}$/.test(mobile.replace(/\s/g, ''))) return 'Enter a South African mobile number, e.g. 0821234567.';
    if (current === 'address' && address.trim().length < 10) return 'Enter your full residential address.';
    if (current === 'identityDoc' && !identityDoc) return 'Choose your identity document.';
    if (current === 'addressDoc' && !addressDoc) return 'Choose your proof of address.';
    return null;
  }
  function record(answer: string) { setTranscript(t => [...t.filter(x => x.question !== QUESTIONS[current]), { question: QUESTIONS[current], answer }]); }
  function next() { const message = validateStep(); setError(message); if (!message) { const value = answers()[current as keyof ReturnType<typeof answers>]; record(current === 'identity' ? `Document ending ${identityNumber.slice(-4)}` : String(value ?? 'Document selected')); persist(); setStep(s => Math.min(s + 1, steps.length - 1)); } }
  function choosePurpose(value: string) { setPurpose(value); setError(null); record(value); persist({ purpose: value }); if (mode === 'chat') setStep(s => s + 1); }
  function sendReply() {
    const text = reply.trim(); if (!text) { next(); return; }
    const setters: Record<string, (s: string) => void> = { purpose: setPurpose, mobile: setMobile, address: setAddress, dob: setDob };
    let value: string | number | null = text;
    if (['amount', 'income', 'expenses'].includes(current)) {
      value = conversationalMoney(text);
      if (value === null || (current === 'amount' && (value < 50000 || value > 10000000)) || (current === 'income' && value <= 0)) { setError('Enter a clear amount, for example R3000 or 3k.'); return; }
      (current === 'amount' ? setAmount : current === 'income' ? setIncome : setExpenses)(value);
    } else if (current === 'term') { value = conversationalTerm(text); if (!value) { setError('Enter a loan period from 1 to 24 months.'); return; } setTerm(value); }
    else if (current === 'identity') { value = text.replace(/\s/g, '').toUpperCase(); if (identityType === 'ID' ? !parseSaId(value).valid : !/^[A-Z0-9]{6,20}$/.test(value)) { setError('Check your document number.'); return; } setIdentityNumber(value); const parsed = identityType === 'ID' ? parseSaId(value) : null; if (!dob && parsed?.valid && parsed.dateOfBirth) { const derivedDob = parsed.dateOfBirth.toISOString().slice(0, 10); setDob(derivedDob); persist({ identityNumber: value, dob: derivedDob }); } }
    else if (current === 'province') { value = PROVINCES.find(p => p.toLowerCase() === text.toLowerCase()) || ''; if (!value) { setError('Choose one of the listed provinces.'); return; } setProvince(value); }
    else if (current === 'employment') { value = Object.entries(EMPLOYMENT_LABELS).find(([k, v]) => k.toLowerCase() === text.toLowerCase() || v.toLowerCase() === text.toLowerCase())?.[0] || ''; if (!value) { setError('Choose your employment status from the form below.'); return; } setEmployment(value as EmploymentStatus); }
    else { if (current === 'mobile' && !/^(\+27|0)[6-8]\d{8}$/.test(text.replace(/\s/g, ''))) { setError('Enter a valid South African mobile number.'); return; } if (current === 'address' && text.length < 10) { setError('Enter your full address.'); return; } if (current === 'dob' && !/^\d{4}-\d{2}-\d{2}$/.test(text)) { setError('Use YYYY-MM-DD for your date of birth.'); return; } setters[current]?.(text); }
    record(current === 'identity' ? `Document ending ${String(value).slice(-4)}` : text);
    persist({ [current === 'identity' ? 'identityNumber' : current]: value }); setReply(''); setError(null); setStep(s => s + 1);
  }
  function upload(file: File | undefined, setter: (f: File | null) => void) {
    if (!file) return;
    if (!['application/pdf', 'image/jpeg', 'image/png'].includes(file.type) || file.size > 1900000) { setError('Choose a PDF, JPG or PNG under 1.9 MB.'); return; }
    setter(file); setError(null); record('Document selected'); persist(); if (mode === 'chat') setStep(s => s + 1);
  }
  const input = (): PersonalLoanInput => ({ amountCents: amount!, termMonths: term, purpose, monthlyIncomeCents: income!, monthlyExpensesCents: expenses!, consent: true, routingConsent: true, idempotencyKey: key.current });
  async function submit(offerId?: string) {
    if (!me || profile.data?.userId !== me.id || initializedUserId.current !== me.id) { setError('Your saved profile is still loading. Refresh the form before submitting.'); return; }
    if (!consent && !saved) return;
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true); setError(null);
    try {
      if (!saved) for (const field of allSteps.filter(s => s !== 'review')) { const message = validateStep(field); if (message) throw new Error(message); }
      await saves.current;
      // Persist the retry identity before any submission can reach the API.
      // If its response is lost, reloading the draft must reuse this same application key.
      if (!saved) { await client.request('PUT', '/me/service-profile/draft', { answers: answers() }); setDraftError(''); }
      if (needsDocuments && !saved) {
        const body = new FormData();
        Object.entries({ identityType, identityNumber, dateOfBirth: dob, province, employmentStatus: employment, mobile: mobile.replace(/\s/g, ''), address, consent: 'true' }).forEach(([k, v]) => { if (v) body.append(k, v); });
        body.append('identity', identityDoc!); body.append('address', addressDoc!);
        await client.consumer.submitPersonalVerification(body);
        // Verification creates the KYC profile on first submission. Re-save the
        // financial answers after that row exists so the profile, not this form
        // payload, remains the source used by the application API.
        await client.request('PUT', '/me/service-profile/draft', { answers: answers() });
      }
      const r = await client.consumer.applyPersonalLoan({ ...input(), ...(offerId ? { offerId } : {}) });
      setSaved(r); applications.reload(); verification.reload();
      await client.request('DELETE', '/me/service-profile/draft').catch(() => undefined);
      if (verification.data?.status === 'VERIFIED' && !offerId) {
        const result = await client.consumer.personalMatches(input()); setMatches(result.matches); setMatchReason(result.reason);
      } else if (!offerId) { setMatchReason('Your application is saved. Lenders will review your request.'); }
      onSubmitted?.();
    } catch (e) { setError(e instanceof ApiError && [0, 502, 503, 504].includes(e.status) ? 'We could not confirm your submission. Your answers are still on this page. Try again to check or resend the same application.' : e instanceof Error ? e.message : 'Could not submit your application. Your answers are still here.'); }
    finally { submitting.current = false; setBusy(false); }
  }
  async function resume(app: PersonalLoanApplication) {
    setAmount(app.amountCents); setTerm(app.termMonths); setPurpose(app.purpose); setIncome(app.monthlyIncomeCents); setExpenses(app.monthlyExpensesCents); key.current = app.idempotencyKey; setSaved(app); setConsent(true); setBusy(true); setError(null);
    try { const r = await client.consumer.personalMatches({ amountCents: app.amountCents, termMonths: app.termMonths, purpose: app.purpose, monthlyIncomeCents: app.monthlyIncomeCents, monthlyExpensesCents: app.monthlyExpensesCents, idempotencyKey: app.idempotencyKey, consent: true, routingConsent: true }); setMatches(r.matches); setMatchReason(r.reason); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not refresh matches'); }
    finally { setBusy(false); }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  const fields = (current: Step) => <>
            {current === 'amount' && <LoanAmountSlider amount={amount} onChange={setAmount} />}
            {current === 'term' && <LoanTermSlider term={term} onChange={setTerm} />}
            {current === 'purpose' && <div className="grid gap-2 sm:grid-cols-2">{PURPOSES.map(p => <Button key={p} type="button" variant="secondary" onClick={() => choosePurpose(p)}>{p}</Button>)}</div>}
            {current === 'income' && <Field label="Take-home income per month" hint="Use a reliable monthly average if your earnings vary."><MoneyInput cents={income} onCents={setIncome} autoFocus /></Field>}
            {current === 'expenses' && <Field label="Expenses and other debt repayments per month" hint="Include rent, food, transport, dependants and debt outside XTRA-CASH. We add your existing XTRA-CASH repayments separately."><MoneyInput cents={expenses} onCents={setExpenses} autoFocus /></Field>}
            {current === 'identity' && <div className="space-y-3"><Field label="Document type"><Select disabled={!!profile.data?.identityNumber} value={identityType} onChange={e => { setIdentityType(e.target.value as 'ID' | 'PASSPORT'); setIdentityNumber(''); }}><option value="ID">South African ID</option><option value="PASSPORT">Passport</option></Select></Field><Field label={identityType === 'ID' ? 'ID number' : 'Passport number'} hint="Format checks do not verify your identity. This number is never sent to the AI assistant."><Input value={identityNumber} autoComplete="off" disabled={!!profile.data?.identityNumber} maxLength={identityType === 'ID' ? 13 : 20} onChange={e => { const identityNumber = e.target.value.replace(/\s/g, '').toUpperCase(); const parsed = identityType === 'ID' ? parseSaId(identityNumber) : null; setIdentityNumber(identityNumber); if (!dob && parsed?.valid && parsed.dateOfBirth) setDob(parsed.dateOfBirth.toISOString().slice(0, 10)); }} /></Field>{identityType === 'ID' && <SaIdDetails value={identityNumber} dateOfBirth={dob} />}</div>}
            {current === 'dob' && <Field label="Date of birth"><Input type="date" value={dob} onChange={e => setDob(e.target.value)} /></Field>}
            {current === 'province' && <Field label="Province"><Select value={province} onChange={e => setProvince(e.target.value)}><option value="">Choose a province</option>{PROVINCES.map(p => <option key={p}>{p}</option>)}</Select></Field>}
            {current === 'employment' && <Field label="Employment status"><Select value={employment} onChange={e => setEmployment(e.target.value as EmploymentStatus)}><option value="">Choose an option</option>{Object.entries(EMPLOYMENT_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>}
            {current === 'mobile' && <Field label="Mobile number" hint="Used to contact you. WhatsApp OTP will be enabled once its provider is connected; this step does not verify ownership."><Input type="tel" autoComplete="tel" value={mobile} onChange={e => setMobile(e.target.value)} /></Field>}
            {current === 'address' && <Field label="Full residential address"><Input autoComplete="street-address" value={address} onChange={e => setAddress(e.target.value)} /></Field>}
            {(current === 'identityDoc' || current === 'addressDoc') && <Field label={current === 'identityDoc' ? 'ID or passport document' : 'Proof of residential address'} hint="A readable PDF, JPG or PNG under 1.9 MB. Documents are available only to you and authorised review staff."><Input type="file" accept="application/pdf,image/jpeg,image/png" onChange={e => upload(e.target.files?.[0], current === 'identityDoc' ? setIdentityDoc : setAddressDoc)} className="h-auto py-3" />{(current === 'identityDoc' ? identityDoc : addressDoc) && <p className="mt-2 flex items-center gap-1 text-sm"><FileCheck className="h-4 w-4" /> Document selected</p>}</Field>}
            {current === 'review' && <div className="space-y-4"><dl className="grid grid-cols-2 gap-3 rounded-2xl bg-surface p-4 text-sm"><div><dt className="text-muted">Amount</dt><dd className="font-bold">{formatZAR(amount ?? 0)}</dd></div><div><dt className="text-muted">Period</dt><dd className="font-bold">{term} months</dd></div><div><dt className="text-muted">Purpose</dt><dd>{purpose}</dd></div><div><dt className="text-muted">Monthly income / expenses</dt><dd>{formatZAR(income ?? 0)} / {formatZAR(expenses ?? 0)}</dd></div></dl><label className={`flex cursor-pointer items-start gap-3 rounded-2xl border-2 p-4 text-sm transition-colors ${consent ? 'border-violet-600 bg-violet-50' : 'border-violet-300 bg-white hover:border-violet-500'}`}><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} aria-required="true" className="mt-0.5 h-6 w-6 shrink-0 cursor-pointer appearance-auto accent-violet-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-700" /><span><b className="block text-ink">Confirm and continue</b><span className="mt-1 block leading-relaxed text-ink/80">I confirm these details are accurate and consent to XTRA-CASH processing my application and documents, sharing my loan request with active accredited lenders so they can consider making an offer. This consent is captured with my application; it is not a loan agreement.</span></span></label><p className="text-sm font-semibold">All active accredited lenders receive your request. You choose whether to accept the offer you receive.</p><p className="text-xs text-muted">Your application and documents will be reviewed by staff. Submitting does not guarantee approval. Credit checks, affordability verification and final lender terms are required before credit can be approved.</p></div>}</>;
  if (verification.loading || profile.loading || !me || profile.data?.userId !== me.id) return <Loading />;
  if (profile.error) return <Alert tone="red">{profile.error}<Button onClick={profile.reload}>Try again</Button></Alert>;
  if (verification.error) return <Alert tone="red">{verification.error}<Button variant="secondary" onClick={verification.reload}>Try again</Button></Alert>;
  return <div className="space-y-8">
    {!compact && <div className="flex items-center justify-between gap-3"><Link href="/app" className="inline-flex items-center gap-1 text-sm font-semibold"><ArrowLeft className="h-4 w-4" /> Your dashboard</Link><StatusBadge status={verification.data?.status ?? 'NOT_STARTED'} /></div>}
    <section className={compact ? "min-w-0" : "grid overflow-hidden rounded-3xl border border-line bg-white lg:grid-cols-3"}>
      {!compact && <aside className="relative overflow-hidden bg-ink p-6 text-white lg:p-8"><div className="absolute -right-12 -top-12 h-48 w-48 rounded-full bg-brand/35 blur-3xl" /><div className="relative"><span className="text-xs font-bold uppercase tracking-widest text-brand-orange">Beyond the till</span><h1 className="mt-3 text-3xl font-black tracking-tight">A personal loan.<br />At your pace.</h1><p className="mt-4 text-sm text-white/70">One question at a time. Your answers stay here while you complete this application.</p><div className="mt-6 flex items-start gap-2 text-xs text-white/70"><LockKeyhole className="h-4 w-4 shrink-0" /><span>Lender names unlock after KYC and FICA review. This is an application, with no guarantee of credit.</span></div></div></aside>}
      <div className={compact ? "min-w-0" : "p-5 sm:p-8 lg:col-span-2"}>
        {saved ? <div className="space-y-5"><div className="flex items-center gap-2 font-bold text-emerald-700"><Check className="h-5 w-5" /> Application saved</div><h2 className="text-2xl font-bold">{formatZAR(saved.amountCents)} over {saved.termMonths} months</h2><StatusBadge status={saved.status} /><p className="text-sm text-muted">Reference {saved.id.slice(0, 8).toUpperCase()}. Your request is awaiting human review. No funds have been paid out.</p>{matchReason && <Alert tone="blue">{matchReason}</Alert>}{saved.lenderId && <Alert tone="green">Your assigned lender has received the application for review.</Alert>}
          {!saved.lenderId && routingPolicy.data?.mode === 'APPLICANT' && matches?.map(m => <Card key={m.offerId}><div className="font-bold">{m.lenderName}</div><div className="text-sm text-muted">{m.offerName}</div><div className="my-3 flex flex-wrap gap-5 text-sm"><span>Monthly <b>{formatZAR(m.monthlyInstallmentCents)}</b></span><span>Total <b>{formatZAR(m.totalRepayableCents)}</b></span><span>Cost of credit <b>{formatZAR(m.costOfCreditCents)}</b></span></div><p className="mb-3 text-xs text-muted">Indicative terms from your declared finances. The lender must verify affordability and provide final terms.</p><Button loading={busy} onClick={() => submit(m.offerId)}>Send to this lender <ArrowRight className="h-4 w-4" /></Button></Card>)}
          {error && <Alert tone="red">{error}</Alert>}<Button variant="secondary" disabled={busy} onClick={() => { setSaved(null); setMatches(null); setMatchReason(null); key.current = crypto.randomUUID(); setStep(0); setConsent(false); setStarted(false); setFinancialCurrent(false); setTranscript([]); setReply(""); setKnownRequest({}); }}>Start another application</Button></div>
        : !started ? <SavedLoanDetails request={knownRequest.amount || knownRequest.term || knownRequest.purpose ? `${formatZAR(amount ?? 0)} · ${term} months${purpose ? ` · ${purpose}` : ""}` : undefined} name={`${me.firstName} ${me.lastName}`.trim()} identity={identityNumber} status={profile.data?.identityStatus || "NOT_STARTED"} province={province} mobile={mobile} address={address} income={income} expenses={expenses} date={profile.data?.financialUpdatedAt || null} reuse={reuse} setReuse={setReuse} financialCurrent={financialCurrent} setFinancialCurrent={setFinancialCurrent} onContinue={start} /> : <form inert={busy} onSubmit={e => { e.preventDefault(); mode === "form" || current === "review" ? submit() : mode === "chat" && reply.trim() ? sendReply() : next(); }}>
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3"><div><span className="block text-sm font-semibold">{mode === "chat" ? "XTRA-CASH application assistant" : "Your application form"}</span><span className="text-xs text-muted">Applying as {me.email} · profile details are saved to this account</span></div><Button type="button" variant="ghost" size="sm" onClick={() => { setMode(mode === "chat" ? "form" : "chat"); setReply(""); setError(null); }}>{mode === "chat" ? "Use form instead" : "Use chat instead"}</Button></div>
          {mode === "chat" && transcript.length > 0 && <div className="mb-5 max-h-48 space-y-3 overflow-y-auto" role="log" aria-label="Application conversation">{transcript.map((t, i) => <div key={i}><p className="rounded-xl bg-surface px-3 py-2 text-sm">{t.question}</p><p className="ml-8 mt-2 rounded-xl bg-brand-soft px-3 py-2 text-sm">{t.answer}</p></div>)}</div>}
          <div className="mb-6"><p className="mb-2 text-xs font-semibold text-muted">Question {Math.min(step + 1, steps.length)} of {steps.length}</p><div role="progressbar" aria-label="Application progress" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={step + 1} className="h-1.5 overflow-hidden rounded-full bg-surface"><div className="h-full rounded-full bg-brand transition-all" style={{ width: `${(step + 1) / steps.length * 100}%` }} /></div></div>
          <h2 ref={question} tabIndex={-1} className="mb-6 text-2xl font-bold tracking-tight outline-none" aria-live="polite">{QUESTIONS[current]}</h2>
          <div className="min-h-32">{mode === "form" ? allSteps.map(field => <section key={field} className="mb-6">{field !== "review" && <h3 className="mb-3 font-semibold">{QUESTIONS[field]}</h3>}{fields(field)}</section>) : fields(current)}</div>
          {mode === "chat" && !["identityDoc", "addressDoc", "review"].includes(current) && <div className="mt-4"><Field label="Or reply in the chat" hint="For amounts, try R3000 or 3k. Your reply fills the application."><Input key={current} value={reply} onChange={e => setReply(e.target.value)} placeholder="Type your answer…" autoComplete="off" maxLength={current === "address" ? 300 : 100} /></Field></div>}
          {draftError && <Alert tone="amber">{draftError}<Button type="button" size="sm" onClick={() => persist()}>Retry saving</Button></Alert>}
          {error && <div className="mt-4" role="alert"><Alert tone="red">{error}</Alert></div>}
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3"><Button type="button" variant="ghost" disabled={step === 0 || busy || mode === "form"} onClick={() => { setStep(s => s - 1); setError(null); }}><ArrowLeft className="h-4 w-4" /> Back</Button><Button loading={busy} disabled={(mode === "form" || current === "review") && !consent} type="submit">{mode === 'form' || current === 'review' ? 'Submit application' : reply.trim() ? 'Send answer' : 'Continue'}<ArrowRight className="h-4 w-4" /></Button></div>
        </form>}
      </div>
    </section>
  </div>;
}

