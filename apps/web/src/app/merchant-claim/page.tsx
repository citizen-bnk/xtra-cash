'use client';

import { QuickRegistration } from '@/components/QuickRegistration';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Alert, Button, Card, useAuth } from '@xtra/ui';

export default function MerchantClaimPage() {
  const { me, client, loading } = useAuth();
  const [verifyMobile, setVerifyMobile] = useState(false);
  const [link, setLink] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const code = window.location.hash.slice(1);
    if (code) sessionStorage.setItem('xtra-merchant-claim', code);
    setLink(code || sessionStorage.getItem('xtra-merchant-claim') || '');
    if (code) window.history.replaceState(null, '', window.location.pathname);
  }, []);

  async function claim() {
    const [id, token] = link.split('.');
    setBusy(true);
    setError('');
    try {
      await client.request('POST', '/merchant-wallet-claims/' + encodeURIComponent(id) + '/claim', { token });
      sessionStorage.removeItem('xtra-merchant-claim');
      setStatus('Payment received in your XTRA-CASH wallet.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to claim the payment.');
    } finally { setBusy(false); }
  }

  return <main className="mx-auto max-w-md p-4">
    <Card className="space-y-4">
      <h1 className="text-2xl font-bold">Claim a payment</h1>
      {error && <Alert tone="amber">{error}</Alert>}
      {status ? <><p role="status">{status}</p><Link href="/app/wallet">Open wallet</Link></>
        : !link ? <p>Open the payment link you received.</p>
        : loading ? <p>Loading…</p>
        : me ? <Button loading={busy} onClick={() => void claim()}>Claim to wallet</Button>
        : <><p>Use the email or mobile number that received the payment.</p>
          <div className="flex flex-wrap gap-4"><Link href="/login?next=%2Fmerchant-claim">Sign in</Link><Link href="/register?next=%2Fmerchant-claim">Create account</Link><button className="underline" onClick={() => setVerifyMobile(!verifyMobile)}>Verify mobile</button></div>{verifyMobile && <QuickRegistration accountType="CONSUMER" afterVerification="/merchant-claim" />}</>}
    </Card>
  </main>;
}
