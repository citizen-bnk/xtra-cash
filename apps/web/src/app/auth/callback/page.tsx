'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Loading, useAuth } from '@xtra/ui';
import { AuthPageShell } from '@/components/AuthPageShell';
import { safeNext } from '@/components/QuickAccess';
import { homeFor } from '@/lib/config';
export default function AuthCallback() {
  const { client, refreshMe } = useAuth(), router = useRouter(), started = useRef(false);
  const [error, setError] = useState<string | null>(null);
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
    let details: { signup?: boolean; next?: string } = {};
    if (raw) {
      try { details = JSON.parse(raw) ?? {}; } catch { /* Use the account's default route. */ }
    }
    client.auth.finishSocial({ state, binding, code }).then(async () => {
      const me = await refreshMe();
      if (!me) { setError('Could not load your account. Please sign in again.'); return; }
      const next = safeNext(typeof details.next === 'string' ? details.next : null, homeFor(me));
      router.replace(details.signup ? '/app/kyc?next=' + encodeURIComponent(next) : next);
    }).catch(e => setError(e instanceof Error ? e.message : 'Could not complete sign-in'));
  }, [client, refreshMe, router]);
  return <AuthPageShell currentPath="/login">{error ? <div className="max-w-lg"><Alert tone="red">{error}</Alert><div className="mt-4 flex flex-wrap gap-4"><Link className="font-semibold underline" href="/login">Back to sign-in</Link><Link className="font-semibold underline" href="/register">Create an account</Link></div></div> : <Loading />}</AuthPageShell>;
}
