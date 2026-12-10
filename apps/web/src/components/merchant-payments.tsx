'use client';

import { useState, type FormEvent } from 'react';
import { formatZAR } from '@xtra/shared';
import { Alert, Button, useApi, useAuth } from '@xtra/ui';

type Payment = { id: string; recipient: string; amount_cents: number; status: string };
type Result = { status: string; claimUrl?: string; emailSent?: boolean };

export function MerchantPayments({ onChange }: { onChange: () => void }) {
  const { client } = useAuth();
  const verification = useApi(c => c.request<{ whatsapp: boolean }>('GET', '/auth/passwordless/configuration'), []);
  const history = useApi(c => c.request<Payment[]>('GET', '/merchant-wallet-claims'), []);
  const [channel, setChannel] = useState<'email' | 'mobile'>('email');
  const [recipient, setRecipient] = useState('');
  const [amount, setAmount] = useState('');
  const [requestId, setRequestId] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState('');

  async function send(event: FormEvent) {
    event.preventDefault();
    const key = requestId || crypto.randomUUID();
    setRequestId(key);
    setBusy(true);
    setError('');
    try {
      const sent = await client.request<Result>('POST', '/merchant-wallet-claims', {
        channel, recipient, amountCents: Math.round(Number(amount) * 100), requestId: key,
      });
      setResult(sent);
      onChange();
      void history.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send the payment.');
    } finally { setBusy(false); }
  }

  async function cancel(id: string) {
    setBusy(true);
    setError('');
    try {
      await client.request('POST', '/merchant-wallet-claims/' + id + '/cancel');
      setResult(null);
      setRequestId('');
      onChange();
      void history.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to cancel the payment.');
    } finally { setBusy(false); }
  }

  function edit() { setRequestId(''); setResult(null); }

  return <div className="space-y-4">
    <form className="space-y-3" onSubmit={send}>
      <label className="block">Send by<select className="block w-full rounded border p-2" value={channel} disabled={busy} onChange={e => { setChannel(e.target.value === 'mobile' ? 'mobile' : 'email'); setRecipient(''); edit(); }}>
        <option value="email">Email</option><option value="mobile" disabled={!verification.data?.whatsapp}>Mobile</option>
      </select></label>
      <label className="block">{channel === 'email' ? 'Merchant email' : 'Merchant mobile number'}
        <input className="block w-full rounded border p-2" type={channel === 'email' ? 'email' : 'tel'} required value={recipient} disabled={busy} onChange={e => { setRecipient(e.target.value); edit(); }} />
      </label>
      <label className="block">Amount (R)
        <input className="block w-full rounded border p-2" type="number" min="1" max="10000" step="0.01" required value={amount} disabled={busy} onChange={e => { setAmount(e.target.value); edit(); }} />
      </label>
      <Button type="submit" loading={busy} disabled={!!result && result.emailSent !== false}>{result?.emailSent === false ? 'Retry email' : 'Send payment'}</Button>
    </form>
    {result?.claimUrl && <a className="underline" href={'sms:' + (recipient.trim().startsWith('0') ? '+27' + recipient.trim().slice(1) : recipient.trim()).replace(/\s/g, '') + '?body=' + encodeURIComponent('Claim your XTRA-CASH payment: ' + result.claimUrl)}>Send claim link by SMS</a>}
    {result?.emailSent === true && <p role="status">Funds held. The claim email was accepted for delivery.</p>}
    {result?.emailSent === false && <Alert tone="amber">Funds held. Email delivery could not be confirmed. Retry or cancel below.</Alert>}
    {error && <Alert tone="amber">{error}</Alert>}
    {history.error && <Alert tone="amber">{history.error}</Alert>}
    <ul className="divide-y">
      {history.data?.map(row => <li className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm" key={row.id}>
        <span className="break-all">{row.recipient} · {formatZAR(row.amount_cents)} · {row.status}</span>
        {row.status === 'HELD' && <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => void cancel(row.id)}>Cancel payment</Button>}
      </li>)}
    </ul>
  </div>;
}
