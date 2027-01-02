'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Alert, Button, Modal, useApi, useAuth } from '@xtra/ui';

export function GoogleAccess({ signup = false, next }: { signup?: boolean; next: string | null }) {
  const { client } = useAuth();
  const availability = useApi(c => c.request<{ google: boolean; linkedin: boolean }>('GET', '/auth/passwordless/configuration'));
  const [confirmProvider, setConfirmProvider] = useState<'google' | 'linkedin' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function start(provider: 'google' | 'linkedin') {
    setBusy(true);
    setError('');
    try {
      const { state, binding, url } = await client.auth.startSocialAccount({ provider, client: 'web', intent: signup ? 'signup' : 'login', ...(signup ? { consent: true } : {}) });
      sessionStorage.setItem('xtra-sign-in-' + state, binding);
      sessionStorage.setItem('xtra-google-return-' + state, JSON.stringify({ signup, next, provider }));
      window.location.assign(url);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not start Google sign-in.');
      setBusy(false);
    }
  }

  return <div className="mt-4 space-y-2">
    <div className="grid grid-cols-2 gap-2">
      <Button type="button" variant="secondary" className="w-full border-slate-300 bg-white text-slate-800 hover:bg-slate-50" loading={busy && confirmProvider === 'google'} disabled={busy || !availability.data?.google} onClick={() => {
        if (signup) { setError(''); setConfirmProvider('google'); } else void start('google');
      }}><GoogleMark />{signup ? 'Continue with Google' : 'Sign in with Google'}</Button>
      <Button type="button" className="w-full border-[#0a66c2] bg-[#0a66c2] text-white hover:bg-[#004182]" loading={busy && confirmProvider === 'linkedin'} disabled={busy || !availability.data?.linkedin} onClick={() => {
        if (signup) { setError(''); setConfirmProvider('linkedin'); } else void start('linkedin');
      }}><LinkedInMark />{signup ? 'Continue with LinkedIn' : 'Sign in with LinkedIn'}</Button>
    </div>
    {!availability.loading && !availability.data?.linkedin && <p className="text-center text-xs text-muted">LinkedIn sign-in will be available after its secure connection is configured.</p>}
    {!availability.loading && availability.data?.google === false && <p className="text-center text-xs text-muted">Google sign-in is currently paused. Use your email and password, or try again later.</p>}
    {availability.error && <Alert tone="amber">Social sign-in options could not be checked. Refresh the page to try again.</Alert>}
    {error && !confirmProvider && <Alert tone="red">{error}</Alert>}
    <Modal open={!!confirmProvider} title="Create your personal account" onClose={() => { if (!busy) setConfirmProvider(null); }}>
      <div className="space-y-4">
        <p className="text-sm text-ink">By continuing, you agree to the XTRA-CASH <Link href="/terms" target="_blank" className="font-bold text-brand-purple underline">Terms &amp; Conditions</Link> and <Link href="/privacy" target="_blank" className="font-bold text-brand-purple underline">Privacy Policy</Link>. You can complete identity verification after signing up.</p>
        {error && <Alert tone="red">{error}</Alert>}
        <Button loading={busy} disabled={!confirmProvider} onClick={() => confirmProvider && void start(confirmProvider)}>Agree and continue with {confirmProvider === 'linkedin' ? 'LinkedIn' : 'Google'}</Button>
      </div>
    </Modal>
  </div>;
}

function GoogleMark() {
  return <svg aria-hidden="true" viewBox="0 0 48 48" className="h-5 w-5 shrink-0">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z" transform="translate(0 5)" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.75 7.18l7.73 6C44.42 37.98 46.98 31.91 46.98 24.55Z" />
    <path fill="#FBBC05" d="M10.53 28.59a14.3 14.3 0 0 1 0-9.18l-7.98-6.19a23.9 23.9 0 0 0 0 21.56l7.98-6.19Z" transform="translate(0 5)" />
    <path fill="#34A853" d="M24 48c6.47 0 11.9-2.13 15.87-5.8l-7.73-6c-2.14 1.44-4.88 2.3-8.14 2.3-6.26 0-11.57-4.22-13.46-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48Z" transform="translate(0 -5)" />
  </svg>;
}

function LinkedInMark() { return <span aria-hidden="true" className="grid h-5 w-5 shrink-0 place-items-center rounded-sm bg-white text-[13px] font-black leading-none text-[#0a66c2]">in</span>; }
