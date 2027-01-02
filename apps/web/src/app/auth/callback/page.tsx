'use client';
import Link from 'next/link';
import type { FormEvent } from 'react';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Button, Field, Input, Loading, useAuth } from '@xtra/ui';
import { AuthPageShell } from '@/components/AuthPageShell';
import { safeNext } from '@/components/QuickAccess';
import { homeFor } from '@/lib/config';
export default function AuthCallback() {
  const { client, refreshMe } = useAuth(), router = useRouter(), started = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [googleSignup, setGoogleSignup] = useState<{ token: string; email: string; firstName: string; lastName: string; next: string | null; provider: 'google' | 'linkedin' } | null>(null);
  const [phone, setPhone] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [consent, setConsent] = useState(false);
  const [savingSignup, setSavingSignup] = useState(false);
  useEffect(() => {
    if (started.current) return; started.current = true;
    const params = new URLSearchParams(window.location.hash.slice(1) || window.location.search);
    const state = params.get('state'), code = params.get('code');
    window.history.replaceState(null, '', '/auth/callback');
    if (params.has('error') || !state || !code) {
      if (state) {
        sessionStorage.removeItem('xtra-sign-in-' + state);
        sessionStorage.removeItem('xtra-google-return-' + state);
      }
      setError('Sign-in was cancelled or did not complete. Please start again.');
      return;
    }
    const binding = sessionStorage.getItem('xtra-sign-in-' + state); sessionStorage.removeItem('xtra-sign-in-' + state);
    if (!binding) { setError('This sign-in session does not belong to this browser. Please start again.'); return; }
    const returnKey = 'xtra-google-return-' + state;
    const raw = sessionStorage.getItem(returnKey);
    sessionStorage.removeItem(returnKey);
    let details: { signup?: boolean; next?: string; provider?: 'google' | 'linkedin' } = {};
    if (raw) {
      try { details = JSON.parse(raw) ?? {}; } catch { /* Use the account's default route. */ }
    }
    client.auth.finishSocial({ state, binding, code }).then(async (result) => {
      if ('signupRequired' in result) {
        if (result.existingAccount || !result.signupToken) {
          const login = new URLSearchParams({ email: result.email, notice: 'social-existing' });
          if (typeof details.next === 'string') login.set('next', details.next);
          router.replace('/login?' + login.toString());
          return;
        }
        setFirstName(result.firstName);
        setLastName(result.lastName);
        setGoogleSignup({ token: result.signupToken, email: result.email, firstName: result.firstName, lastName: result.lastName, next: typeof details.next === 'string' ? details.next : null, provider: details.provider === 'linkedin' ? 'linkedin' : 'google' });
        return;
      }
      const me = await refreshMe();
      if (!me) { setError('Could not load your account. Please sign in again.'); return; }
      const next = safeNext(typeof details.next === 'string' ? details.next : null, homeFor(me));
      router.replace(details.signup ? '/app/kyc?next=' + encodeURIComponent(next) : next);
    }).catch(e => setError(e instanceof Error ? e.message : 'Could not complete sign-in'));
  }, [client, refreshMe, router]);
  async function createGoogleAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!googleSignup || !consent) return;
    setSavingSignup(true); setError(null);
    try {
      await client.auth.completeSocialSignup({ provider: googleSignup.provider, signupToken: googleSignup.token, firstName: firstName.trim(), lastName: lastName.trim(), phone: phone.replace(/\s/g, ''), consent: true });
      const me = await refreshMe();
      if (!me) throw new Error(`Your account was created, but we could not open it. Please sign in with ${googleSignup.provider === 'linkedin' ? 'LinkedIn' : 'Google'} again.`);
      router.replace(safeNext(googleSignup.next, '/app/kyc'));
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not finish creating your account.'); }
    finally { setSavingSignup(false); }
  }
  const providerName = googleSignup?.provider === 'linkedin' ? 'LinkedIn' : 'Google';
  return <AuthPageShell currentPath={googleSignup ? '/register' : '/login'}>{googleSignup ? <form onSubmit={createGoogleAccount} className="w-full max-w-lg space-y-4 rounded-3xl border border-violet-100 bg-white p-5 shadow-xl sm:p-7"><div><p className="text-xs font-bold uppercase tracking-widest text-brand-purple">Create your account</p><h1 className="mt-1 text-2xl font-black">Let’s get you started</h1><p className="mt-1 text-sm text-muted">This {providerName} email is not registered yet. Add your mobile number to create your XTRA-CASH account.</p></div><p className="rounded-xl bg-violet-50 px-3 py-2 text-sm font-semibold text-ink">{providerName} email · {googleSignup.email}</p><div className="grid gap-3 sm:grid-cols-2"><Field label="First name"><Input required autoComplete="given-name" value={firstName} onChange={event => setFirstName(event.target.value)} /></Field><Field label="Surname"><Input required autoComplete="family-name" value={lastName} onChange={event => setLastName(event.target.value)} /></Field></div><Field label="South African mobile number"><Input required autoComplete="tel" type="tel" placeholder="082 123 4567" value={phone} onChange={event => setPhone(event.target.value)} /></Field><label className={`flex cursor-pointer items-start gap-3 rounded-xl border-2 p-3 text-sm ${consent ? 'border-violet-600 bg-violet-50' : 'border-violet-200 bg-white'}`}><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} aria-required="true" className="mt-0.5 h-5 w-5 shrink-0 accent-violet-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-700" /><span className="text-ink">I agree to the XTRA-CASH <Link href="/terms" target="_blank" className="font-bold text-brand-purple underline">Terms</Link> and <Link href="/privacy" target="_blank" className="font-bold text-brand-purple underline">Privacy Policy</Link>.</span></label>{error && <Alert tone="red">{error}</Alert>}<Button type="submit" className="w-full" loading={savingSignup} disabled={!consent}>Create account and continue</Button></form> : error ? <div className="max-w-lg"><Alert tone="red">{error}</Alert><div className="mt-4 flex flex-wrap gap-4"><Link className="font-semibold underline" href="/login">Back to sign-in</Link><Link className="font-semibold underline" href="/register">Create an account</Link></div></div> : <Loading />}</AuthPageShell>;
}
