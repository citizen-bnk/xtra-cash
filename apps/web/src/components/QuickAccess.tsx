'use client';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Alert, Button, Field, Input, Loading, PasswordResetLink, useAction, useAuth } from '@xtra/ui';
import { ArrowLeft, ArrowRight, Check, Eye, EyeOff, IdCard, LockKeyhole, Mail, Phone, UserRound } from 'lucide-react';
import { GoogleAccess } from './GoogleAccess';
import { SaIdDetails } from './SaIdDetails';
import { ADMIN_URL, homeFor } from '@/lib/config';

export function safeNext(value: string | null, fallback = '/app') {
  return value && (value === '/merchant-claim' || /^\/lender-invite(\?|$)/.test(value) || /^\/(app|lender|affiliate)(\/|\?|$)/.test(value) || /^\/scanqr\/?(\?|$)/.test(value)) && !value.includes('\\') ? value : fallback;
}
export function QuickAccess({ initialRegister = false }: { initialRegister?: boolean }) {
  const params = useSearchParams(), router = useRouter();
  const { client, refreshMe, me, loading } = useAuth();
  const switchAccount = useAction(async () => {
    await client.request('POST', '/auth/logout', {});
    window.location.reload();
  });
  const register = initialRegister;
  const [stage, setStage] = useState(register ? 0 : 1);
  const prefilledEmail = params.get('email')?.trim() ?? '';
  const [identifier, setIdentifier] = useState(prefilledEmail), [fullName, setFullName] = useState(''), [idNumber, setIdNumber] = useState(''), [mobile, setMobile] = useState(''), [email, setEmail] = useState(prefilledEmail);
  const [password, setPassword] = useState(''), [confirmPassword, setConfirmPassword] = useState(''), [agree, setAgree] = useState(false);
  const [showPassword, setShowPassword] = useState(false), [showConfirm, setShowConfirm] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault(); setError('');
    if (register && stage === 1) {
      if (!fullName.trim().includes(' ')) { setError('Enter your first name and surname as shown on your identity document.'); return; }
      if (!mobile.trim()) { setError('Enter your mobile number.'); return; }
      if (idNumber.replace(/\D/g, '').length !== 13) { setError('Enter your 13-digit South African ID number. You can finish identity checks after creating your account.'); return; }
      setStage(2); return;
    }
    setBusy(true);
    try {
      if (register) {
        if (password.length < 12) throw new Error('Use at least 12 characters for your password.');
        if (password !== confirmPassword) throw new Error('Your passwords do not match.');
        if (!agree) throw new Error('Agree to the Terms & Conditions to continue.');
        const accountIdentifier = email.trim() || mobile.trim().replace(/\s/g, '');
        await client.auth.quickRegister({ identifier: accountIdentifier, password, consent: agree, accountType: 'CONSUMER', referralCode: params.get('ref') || undefined });
        sessionStorage.setItem('xc.pendingIdNumber', idNumber.replace(/\D/g, ''));
        const [firstName, ...rest] = fullName.trim().split(/\s+/);
        try { await client.request('PUT', '/auth/passwordless/profile', { firstName, lastName: rest.join(' ') }); } catch { /* Name can be completed from Profile after account creation. */ }
      } else {
        await client.auth.login(identifier.trim(), password);
      }
      const me = await refreshMe();
      if (!me) throw new Error('Please sign in again.');
      if (!me.roles.some(r => ['CONSUMER', 'LENDER', 'AFFILIATE'].includes(r))) { await client.auth.logout(); setError('Staff accounts use the back-office sign-in below.'); return; }
      if (register) {
        const afterKyc = safeNext(params.get('next'), '/app');
        router.replace(afterKyc === '/merchant-claim' ? afterKyc : `/app/kyc?next=${encodeURIComponent(afterKyc)}`);
      } else router.replace(safeNext(params.get('next'), homeFor(me)));
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not continue.'); }
    finally { setBusy(false); }
  }
  if (loading) return <Loading/>;
  if (me) return <div className="mx-auto max-w-md space-y-4">
    <h1 className="text-2xl font-bold">You’re signed in</h1>
    <p className="break-words text-sm text-muted">{me.email}</p>
    <Button className="w-full" onClick={() => window.location.assign(safeNext(params.get('next'), homeFor(me)))}>Continue to my account</Button>
    <Button className="w-full" variant="secondary" loading={switchAccount.loading} onClick={() => void switchAccount.run()}>Sign in with another account</Button>
    {switchAccount.error && <Alert tone="red">Couldn’t sign out. Check your connection and try again.</Alert>}
  </div>;
  if (register && stage === 0) return <div className="mx-auto w-full max-w-md animate-fade-in">
    <div className="mb-6 text-center"><p className="text-[11px] font-extrabold uppercase tracking-[.16em] text-[#9b14bc]">Welcome to XTRA-CASH</p><h1 className="mt-2 text-3xl font-extrabold tracking-tight text-[#28133b]">A simpler way to get started</h1><p className="mt-2 text-sm leading-relaxed text-slate-600">Create your customer account in a few quick steps.</p></div>
    <button type="button" onClick={() => setStage(1)} className="flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl bg-gradient-to-r from-[#7500bb] via-[#a600d4] to-[#d91f63] px-5 text-left font-extrabold text-white shadow-[0_10px_26px_rgba(117,0,187,.2)] transition hover:brightness-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7500bb]">Create customer account <ArrowRight className="h-5 w-5" /></button>
    <GoogleAccess signup next={params.get('next')} />
    <p className="mt-5 text-center text-sm text-slate-600">Already have an account? <Link className="font-extrabold text-[#7906b5] underline underline-offset-2" href={`/login?${new URLSearchParams({ ...(params.get('email') ? { email: params.get('email')! } : {}), ...(params.get('next') ? { next: params.get('next')! } : {}) }).toString()}`}>Log in</Link></p>
    <div className="mt-4 flex justify-center"><Link href="/" className="text-xs font-semibold text-slate-500 underline underline-offset-2">Home</Link></div>
  </div>;

  return <div className="mx-auto w-full max-w-md animate-fade-in">
    {register && <section>
      <div className="mb-5 flex items-center justify-between gap-3"><button type="button" aria-label="Back" onClick={() => { setError(''); setStage(s => Math.max(0, s - 1)); }} className="grid h-10 w-10 place-items-center rounded-full bg-[#f6effb] text-[#632292]"><ArrowLeft className="h-5 w-5" /></button><span className="text-xs font-bold text-slate-500">Step {stage === 1 ? 1 : 2} of 2</span></div>
      <div className="mb-5 h-2 overflow-hidden rounded-full bg-[#ece5f3]"><div className="h-full rounded-full bg-gradient-to-r from-[#a600d4] to-[#ee147e] transition-all" style={{ width: `${stage === 1 ? 50 : 100}%` }} /></div>
      <div className="mb-5"><p className="text-xs font-extrabold uppercase tracking-[.15em] text-[#9b14bc]">{stage === 1 ? 'Your details' : 'Secure your account'}</p><h1 className="mt-1 text-2xl font-extrabold text-[#28133b]">{stage === 1 ? 'Your personal details' : 'Create a password'}</h1><p className="mt-1 text-sm text-slate-600">{stage === 1 ? 'We’ll use these details to set up your profile.' : 'Choose a password to protect your account.'}</p></div>
      <form onSubmit={submit} className="space-y-4">
        {stage === 1 && <>
          <Field label="Full Names"><IconInput icon={UserRound}><Input autoComplete="name" value={fullName} onChange={e => setFullName(e.target.value)} required maxLength={120} placeholder="Full names" /></IconInput></Field>
          <Field label="South African ID Number" hint="Your ID will prefill the identity check after registration."><IconInput icon={IdCard}><Input inputMode="numeric" autoComplete="off" value={idNumber} onChange={e => setIdNumber(e.target.value.replace(/\D/g, '').slice(0, 13))} required maxLength={13} placeholder="13 digit ID number" /></IconInput></Field><SaIdDetails value={idNumber} />
          <Field label="Email Address (Optional)"><IconInput icon={Mail}><Input type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} maxLength={254} placeholder="Email address" /></IconInput></Field>
          <Field label="Mobile Number"><IconInput icon={Phone}><Input type="tel" inputMode="tel" autoComplete="tel" value={mobile} onChange={e => setMobile(e.target.value)} required maxLength={24} placeholder="Mobile number" /></IconInput></Field>
        </>}
        {stage === 2 && <>
          <Field label="Create Password" hint="Use at least 12 characters."><IconInput icon={LockKeyhole}><Input type={showPassword ? 'text' : 'password'} autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} required minLength={12} maxLength={72} placeholder="Create password" /><button type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword(v => !v)} className="absolute right-1 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-lg text-slate-500">{showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button></IconInput></Field>
          <Field label="Confirm Password"><IconInput icon={LockKeyhole}><Input type={showConfirm ? 'text' : 'password'} autoComplete="new-password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} required minLength={12} maxLength={72} placeholder="Confirm password" /><button type="button" aria-label={showConfirm ? 'Hide confirmation password' : 'Show confirmation password'} onClick={() => setShowConfirm(v => !v)} className="absolute right-1 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-lg text-slate-500">{showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button></IconInput></Field>
          <ul className="grid grid-cols-2 gap-x-2 gap-y-1 rounded-xl bg-[#f7f1fb] p-3 text-[11px] text-slate-600"><PasswordRule ok={password.length >= 12}>At least 12 characters</PasswordRule><PasswordRule ok={/[0-9]/.test(password)}>Includes a number</PasswordRule><PasswordRule ok={/[A-Z]/.test(password)}>Uppercase letter</PasswordRule><PasswordRule ok={/[^A-Za-z0-9]/.test(password)}>Special character</PasswordRule></ul>
          <label className="flex cursor-pointer items-start gap-3 rounded-xl border-2 border-[#6f11a7]/45 bg-[#f5e9fd] p-3 text-sm text-[#28133b]"><input className="mt-0.5 h-5 w-5 shrink-0 cursor-pointer accent-[#740bb0]" type="checkbox" checked={agree} onChange={e => setAgree(e.target.checked)} /><span>I agree to the <Link href="/terms" target="_blank" className="font-bold text-[#7411af] underline">Terms &amp; Conditions</Link> and <Link href="/privacy" target="_blank" className="font-bold text-[#7411af] underline">Privacy Policy</Link>.</span></label>
        </>}
        {['google-existing', 'social-existing'].includes(params.get('notice') ?? '') && <Alert tone="blue">This email already has an XTRA-CASH account. Sign in with your password, or reset it if needed.</Alert>}
          {error && <Alert tone="red">{error}</Alert>}
        <Button className="w-full rounded-xl bg-[#fb9320] text-[#1b1030] hover:bg-[#df7b10]" size="lg" loading={busy} disabled={register && stage === 2 && (!agree || password !== confirmPassword)}>{register ? stage === 1 ? 'Continue' : 'Create account' : 'Login'} <ArrowRight className="h-4 w-4" /></Button>
      </form>
      </section>}
      {!register && <section>
        <div className="mb-5 text-center md:text-left"><p className="hidden text-xs font-bold uppercase tracking-[.16em] text-brand-purple md:block">XTRA-CASH account</p><h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">Welcome back</h1><p className="mt-1 hidden text-sm text-muted sm:block">Sign in to your account.</p></div>
        <form onSubmit={submit} className="space-y-4">
          <Field label="Email address"><IconInput icon={Mail}><Input type="email" inputMode="email" autoComplete="email" value={identifier} onChange={e => setIdentifier(e.target.value)} required maxLength={254} placeholder="you@example.com" /></IconInput></Field>
          <Field label="Password"><IconInput icon={LockKeyhole}><Input type={showPassword ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required maxLength={72} placeholder="Enter your password" /><button type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword(v => !v)} className="absolute right-1 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-lg text-muted">{showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button></IconInput></Field>
          {['google-existing', 'social-existing'].includes(params.get('notice') ?? '') && <Alert tone="blue">This email already has an XTRA-CASH account. Sign in with your password, or reset it if needed.</Alert>}
          {error && <Alert tone="red">{error}</Alert>}
          <Button className="w-full rounded-xl bg-brand-orange text-ink hover:bg-brand-orange-dark" size="lg" loading={busy}>Log in <ArrowRight className="h-4 w-4" /></Button>
        </form>
      </section>}
      {(!register || stage === 1) && <GoogleAccess signup={register} next={params.get('next')} />}
      {register ? <div className="mt-6 text-center text-sm text-muted">Already have an account? <Link href={`/login?${new URLSearchParams({ ...(params.get('email') ? { email: params.get('email')! } : {}), ...(params.get('next') ? { next: params.get('next')! } : {}) }).toString()}`} className="font-bold text-brand-purple underline">Log in</Link></div> : <nav aria-label="Sign-in links" className="mt-5 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-[11px] sm:gap-x-6 sm:text-xs"><Link href="/" className="font-semibold text-muted underline underline-offset-2">Home</Link><PasswordResetLink email={params.get('email') ?? ''} /><Link href={`/register?${new URLSearchParams({ ...(params.get('email') ? { email: params.get('email')! } : {}), ...(params.get('next') ? { next: params.get('next')! } : {}) }).toString()}`} className="font-semibold text-brand-purple underline underline-offset-2">Register</Link><Link href={`${ADMIN_URL}/login`} className="font-semibold text-brand-purple underline underline-offset-2">Back office</Link></nav>}
  </div>;
}

function IconInput({ icon: Icon, children }: { icon: typeof UserRound; children: React.ReactNode }) { return <span className="relative block [&>input]:h-12 [&>input]:rounded-xl [&>input]:border-[#d5c9e0] [&>input]:bg-white [&>input]:pl-11 [&>input]:pr-10 [&>input]:text-sm [&>input]:placeholder:text-slate-400"><Icon className="pointer-events-none absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-[#6d5c7c]" />{children}</span>; }
function PasswordRule({ ok, children }: { ok: boolean; children: React.ReactNode }) { return <li className="flex items-center gap-1.5"><Check className={`h-3.5 w-3.5 ${ok ? 'text-emerald-600' : 'text-slate-300'}`} />{children}</li>; }

