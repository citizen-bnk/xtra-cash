'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Alert, Button, Modal, useApi, useAuth } from '@xtra/ui';

export function GoogleAccess({ signup = false, next, referralCode }: { signup?: boolean; next: string | null; referralCode?: string }) {
  const { client } = useAuth();
  const availability = useApi(c => c.request<{ google: boolean }>('GET', '/auth/passwordless/configuration'));
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function start() {
    setBusy(true);
    setError('');
    try {
      const { state, binding, url } = await client.request<{ state: string; binding: string; url: string }>(
        'POST', '/auth/passwordless/google/start',
        { client: 'web', intent: signup ? 'signup' : 'login', ...(signup ? { consent: true } : {}) },
      );
      sessionStorage.setItem('xtra-sign-in-' + state, binding);
      sessionStorage.setItem('xtra-google-return-' + state, JSON.stringify({ signup, next, referralCode }));
      window.location.assign(url);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not start Google sign-in.');
      setBusy(false);
    }
  }

  if (!availability.data?.google) return null;
  return <div className="mt-4 space-y-2">
    <Button type="button" variant="secondary" className="w-full" loading={busy && !confirm} disabled={busy} onClick={() => {
      if (signup) { setError(''); setConfirm(true); } else void start();
    }}>{signup ? 'Sign up with Google' : 'Sign in with Google'}</Button>
    {error && !confirm && <Alert tone="red">{error}</Alert>}
    <Modal open={confirm} title="Create your personal account" onClose={() => { if (!busy) setConfirm(false); }}>
      <div className="space-y-4">
        <p className="text-sm text-ink">By continuing, you agree to the XTRA-CASH <Link href="/terms" target="_blank" className="font-bold text-brand-purple underline">Terms &amp; Conditions</Link> and <Link href="/privacy" target="_blank" className="font-bold text-brand-purple underline">Privacy Policy</Link>. You can complete identity verification after signing up.</p>
        {error && <Alert tone="red">{error}</Alert>}
        <Button loading={busy} onClick={start}>Agree and continue with Google</Button>
      </div>
    </Modal>
  </div>;
}
