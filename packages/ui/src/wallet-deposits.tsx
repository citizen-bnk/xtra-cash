'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { formatZAR } from '@xtra/shared';
import { useApi, useAuth } from './api';
import { Alert, Button, Card, Field, Input, MoneyInput, Select, StatusBadge } from './components';

type Deposit = { id: string; amount_cents: number; reference: string; status: string; note?: string; first_name?: string; last_name?: string };
type Method = 'EFT' | 'CARD' | 'BANK' | 'DEBIT_CHECK' | 'PAYSHAP';
type WalletDetails = {
  bankDetails: string | null;
  depositReference: string;
  referenceSource: string;
  deposits: Deposit[];
};
type BankOption = { code: string; name: string };
type Beneficiary = { id: string; bankCode: string; last4: string; status: string; verifiedAt?: string | null };

const presets = [10000, 20000, 50000, 100000, 200000];
const methodLabels: Record<Method, string> = { EFT: 'EFT', CARD: 'Card', BANK: 'Bank account', DEBIT_CHECK: 'Debit check', PAYSHAP: 'PayShap' };

export function WalletTopUp() {
  const { client } = useAuth();
  const data = useApi(c => c.request<WalletDetails>('GET', '/me/wallet/deposits'));
  const wallet = useApi(c => c.request<{ beneficiaries: Beneficiary[] }>('GET', '/wallet'));
  const banks = useApi(c => c.request<BankOption[]>('GET', '/wallet/banks'));
  const [amount, setAmount] = useState<number | null>(null);
  const [addTenPercent, setAddTenPercent] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [step, setStep] = useState<1 | 2>(1);
  const [method, setMethod] = useState<Method>('EFT');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [deposit, setDeposit] = useState<Deposit>();
  const [bankForm, setBankForm] = useState(false);
  const [bankCode, setBankCode] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [accountType, setAccountType] = useState('CHEQUE');
  const [password, setPassword] = useState('');
  const [payShapPhone, setPayShapPhone] = useState('');
  const key = useRef('');
  const requestedCents = amount ? Math.round(amount) : 0;
  const extraCents = addTenPercent ? Math.round(requestedCents * 0.1) : 0;
  const dueCents = requestedCents + extraCents;
  const pending = (data.data?.deposits ?? []).filter(item => item.status === 'PENDING' && item.id !== deposit?.id);
  const pendingCents = pending.reduce((sum, item) => sum + Number(item.amount_cents), 0);
  const savedBanks = wallet.data?.beneficiaries ?? [];

  function addPreset(cents: number) {
    setAmount(current => (current ?? 0) + cents);
    key.current = '';
    setDeposit(undefined);
  }
  function next() {
    if (dueCents < 100 || dueCents > 10000000) return;
    setError(''); setStep(2);
  }
  async function requestEft() {
    if (dueCents < 100 || busy) return;
    setBusy(true); setError('');
    try {
      key.current ||= crypto.randomUUID();
      const created = await client.request<Deposit>('POST', '/me/wallet/deposits', { amountCents: dueCents, clientKey: key.current, termsAccepted: true, termsVersion: '1.0-2026-12-11' });
      setDeposit(created);
      await data.reload();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not create your deposit request.'); }
    finally { setBusy(false); }
  }
  async function linkBank() {
    setBusy(true); setError('');
    try {
      await client.request('POST', '/wallet/beneficiaries', { bankCode, accountNumber, accountType, password });
      setBankForm(false); setAccountNumber(''); setPassword('');
      await wallet.reload();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not link this bank account.'); }
    finally { setBusy(false); }
  }

  return <div className="space-y-3">
    {(error || data.error) && <Alert tone="red">{error || data.error}</Alert>}
    {data.loading && !data.data && <p className="text-sm text-muted">Loading top-up options…</p>}
    {step === 1 && <>
      <Card className="space-y-3 p-4">
        <div><p className="text-sm font-semibold">How much to add?</p><p className="text-xs text-muted">Choose an amount or enter your own.</p></div>
        <Field label="Top-up amount"><MoneyInput cents={amount} onCents={value => { setAmount(value); key.current = ''; setDeposit(undefined); }} aria-label="Top-up amount" /></Field>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
          {presets.map(cents => <Button key={cents} type="button" variant="secondary" size="sm" className="min-h-10 px-2" onClick={() => addPreset(cents)}>
            <span aria-hidden="true" className="font-bold text-brand-purple">+</span>{formatZAR(cents)}
          </Button>)}
        </div>
        <label className="flex cursor-pointer items-center gap-2 rounded-xl bg-brand-soft/60 px-3 py-2 text-sm">
          <input type="checkbox" checked={addTenPercent} onChange={event => setAddTenPercent(event.target.checked)} className="h-4 w-4 accent-brand-purple" />
          Add 10% to wallet <span className="ml-auto font-semibold">{formatZAR(extraCents)}</span>
        </label>
        <div className="flex items-center justify-between border-t border-line pt-3 text-sm"><span>Pay in next step</span><strong>{formatZAR(dueCents)}</strong></div>
        <Button className="w-full" disabled={dueCents < 100 || dueCents > 10000000} onClick={next}>Review · Pay {formatZAR(dueCents)}</Button>
      </Card>
      {data.data?.deposits.filter(item => item.status === 'PENDING').length ? <div className="space-y-2">
        <p className="px-1 text-xs font-semibold uppercase tracking-wide text-muted">Already requested</p>
        {data.data.deposits.filter(item => item.status === 'PENDING').slice(0, 4).map(item => <div key={item.id} className="flex items-center justify-between rounded-xl border border-line bg-white px-3 py-2 text-sm"><span>{item.reference}</span><strong>{formatZAR(item.amount_cents)}</strong></div>)}
      </div> : null}
    </>}

    {step === 2 && <div className="space-y-3">
      <Card className="space-y-2 p-4">
        <div className="flex items-center justify-between text-sm"><span>This top-up</span><strong>{formatZAR(dueCents)}</strong></div>
        {extraCents > 0 && <div className="flex justify-between text-xs text-muted"><span>Includes 10% extra</span><span>{formatZAR(extraCents)}</span></div>}
        {pending.length > 0 && <>
          <div className="my-1 border-t border-line" />
          <div className="flex justify-between text-xs"><span>{pending.length} other deposit{pending.length === 1 ? '' : 's'} pending</span><strong>{formatZAR(pendingCents)}</strong></div>
          <details className="rounded-lg bg-surface px-2 py-1.5">
            <summary className="cursor-pointer text-xs font-semibold text-brand-dark">View previous requests</summary>
            <div className="max-h-36 space-y-1 overflow-y-auto py-2">{pending.map(item => <div key={item.id} className="flex justify-between gap-3 text-xs"><span className="truncate">{item.reference}</span><span className="shrink-0">{formatZAR(item.amount_cents)}</span></div>)}</div>
          </details>
          <div className="flex justify-between border-t border-line pt-2 text-sm"><span>Pending total, including this</span><strong>{formatZAR(pendingCents + dueCents)}</strong></div>
        </>}
      </Card>
      <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-violet-200 bg-violet-50 p-3 text-sm text-ink">
        <input type="checkbox" checked={termsAccepted} onChange={event => setTermsAccepted(event.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-violet-700" />
        <span>I’ve read and agree to the <Link href="/terms#section-3" target="_blank" className="font-bold text-violet-800 underline">wallet funding terms</Link>.</span>
      </label>
      <div className="grid grid-cols-3 gap-1 rounded-xl bg-brand-soft/60 p-1 sm:grid-cols-5">
        {(['EFT', 'CARD', 'BANK', 'DEBIT_CHECK', 'PAYSHAP'] as Method[]).map(item => <button type="button" key={item} onClick={() => { setMethod(item); setError(''); }} className={`rounded-lg px-2 py-2 text-xs font-semibold ${method === item ? 'bg-white text-brand-dark shadow-sm' : 'text-muted'}`}>{methodLabels[item]}</button>)}
      </div>

      {method === 'EFT' && <Card className="space-y-3 p-4">
        {deposit ? <>
          <div className="flex items-center justify-between"><p className="text-sm font-semibold">Deposit request ready</p><StatusBadge status={deposit.status} /></div>
          <div className="rounded-xl bg-brand-soft/50 p-3 text-sm"><div className="flex justify-between"><span>Deposit</span><strong>{formatZAR(deposit.amount_cents)}</strong></div><p className="mt-2 text-xs text-muted">Use your reference exactly as shown</p><strong className="font-mono">{deposit.reference}</strong></div>
          <p className="whitespace-pre-wrap text-sm">{data.data?.bankDetails}</p>
          <p className="text-xs text-muted">Funds appear as pending until XTRA-CASH confirms the transfer. A deposit invoice is sent to your registered email.</p>
        </> : <>
          <p className="text-sm font-semibold">Pay by EFT</p>
          <div className="rounded-xl bg-brand-soft/50 p-3 text-sm"><div className="flex justify-between"><span>Amount to deposit</span><strong>{formatZAR(dueCents)}</strong></div><p className="mt-2 text-xs text-muted">Your payment reference · {data.data?.referenceSource || 'Account reference'}</p><strong className="font-mono">{data.data?.depositReference || 'Create a request to generate reference'}</strong></div>
          {data.data?.bankDetails ? <p className="whitespace-pre-wrap text-sm">{data.data.bankDetails}</p> : <p className="text-sm text-muted">Deposit account details are being set up.</p>}
          <Button className="w-full" loading={busy} disabled={!termsAccepted || !data.data?.bankDetails} onClick={() => void requestEft()}>Create EFT request · {formatZAR(dueCents)}</Button>
          <p className="text-xs text-muted">Previous pending requests stay separate above; each is reconciled individually.</p>
        </>}
      </Card>}

      {method === 'CARD' && <Card className="space-y-2 p-4"><p className="text-sm font-semibold">Pay by card</p><p className="text-sm text-muted">Secure card top-ups will be available when the payment provider is connected. Card details are not collected or stored here.</p><Button className="w-full" disabled>Card top-up unavailable</Button></Card>}

      {method === 'BANK' && <Card className="space-y-3 p-4">
        <div><p className="text-sm font-semibold">Linked bank accounts</p><p className="text-xs text-muted">Your saved account details are encrypted. Linking does not initiate a debit.</p></div>
        {savedBanks.length ? savedBanks.map(item => <div key={item.id} className="flex items-center justify-between rounded-xl border border-line px-3 py-2 text-sm"><span>{item.bankCode} ···· {item.last4}</span><StatusBadge status={item.status} /></div>) : <p className="text-sm text-muted">No saved bank accounts.</p>}
        {!bankForm ? <Button variant="secondary" className="w-full" onClick={() => setBankForm(true)}>+ Link bank account</Button> : <div className="space-y-3">
          <Field label="Bank"><Select value={bankCode} onChange={event => setBankCode(event.target.value)}><option value="">Choose bank</option>{(banks.data ?? []).map(bank => <option key={bank.code} value={bank.code}>{bank.name}</option>)}</Select></Field>
          <Field label="Account number"><Input inputMode="numeric" value={accountNumber} onChange={event => setAccountNumber(event.target.value.replace(/\D/g, '').slice(0, 20))} /></Field>
          <Field label="Account type"><Select value={accountType} onChange={event => setAccountType(event.target.value)}><option value="CHEQUE">Cheque / Current</option><option value="SAVINGS">Savings</option><option value="TRANSMISSION">Transmission</option></Select></Field>
          <Field label="Confirm your password"><Input type="password" value={password} onChange={event => setPassword(event.target.value)} autoComplete="current-password" /></Field>
          <div className="flex gap-2"><Button loading={busy} disabled={!bankCode || accountNumber.length < 6 || !password} onClick={() => void linkBank()}>Save securely</Button><Button variant="secondary" disabled={busy} onClick={() => setBankForm(false)}>Cancel</Button></div>
        </div>}
        <p className="text-xs text-muted">For now, use EFT to add funds. Automatic bank debit requires a connected debit-order provider.</p>
      </Card>}

      {method === 'DEBIT_CHECK' && <Card className="space-y-3 p-4"><p className="text-sm font-semibold">Debit check</p><p className="text-sm text-muted">A debit check verifies account details and requests authority for an immediate debit order. The debit-order connection is not active yet, so no money will be collected here.</p><Button variant="secondary" className="w-full" disabled>Debit check unavailable</Button><Button variant="secondary" className="w-full" onClick={() => setMethod('BANK')}>Link bank details</Button></Card>}

      {method === 'PAYSHAP' && <Card className="space-y-3 p-4"><p className="text-sm font-semibold">PayShap request</p><Field label="Mobile number"><Input inputMode="tel" placeholder="e.g. 072 123 4567" value={payShapPhone} onChange={event => setPayShapPhone(event.target.value)} /></Field><p className="text-xs text-muted">A PayShap payment request will be sent when the bank connection is enabled. EFT is available meanwhile.</p><Button className="w-full" disabled>PayShap request unavailable</Button></Card>}
      <Button variant="secondary" className="w-full" onClick={() => { setStep(1); setError(''); }}>← Back to amount</Button>
    </div>}
  </div>;
}

export function WalletDepositQueue() {
  const { client } = useAuth();
  const data = useApi(c => c.request<Deposit[]>('GET','/money/wallet/deposits'));
  const [selected, setSelected] = useState('');
  const [bankReference, setBankReference] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function decide(action: 'CONFIRM' | 'REJECT') {
    setBusy(true); setError('');
    try {
      await client.request('POST','/money/wallet/deposits/'+selected+'/decision',{ action,note,...(action === 'CONFIRM' ? {bankReference} : {}) });
      setSelected(''); await data.reload();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not update the deposit.'); }
    finally { setBusy(false); }
  }
  return <Card className="space-y-3"><h2 className="text-lg font-bold">Wallet deposits</h2>
    {(error || data.error) && <Alert tone="red">{error || data.error}</Alert>}
    {data.data?.length === 0 && <p className="text-sm text-muted">No deposits to review.</p>}
    {data.data?.map(item => <div key={item.id} className="space-y-2 border-t border-line py-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm"><span>{item.first_name} {item.last_name} · {item.reference} · {formatZAR(item.amount_cents)}</span>
        {item.status === 'PENDING' ? <Button type="button" size="sm" variant="secondary" onClick={() => { setSelected(item.id);setBankReference('');setNote('');setError(''); }}>Review</Button> : <StatusBadge status={item.status}/>}</div>
      {selected === item.id && <div className="grid gap-3 rounded-xl bg-surface p-3">
        <Field label="Bank transaction reference"><Input value={bankReference} maxLength={150} onChange={event => setBankReference(event.target.value)} /></Field>
        <Field label="Receipt or rejection note"><Input value={note} maxLength={1000} onChange={event => setNote(event.target.value)} /></Field>
        <div className="flex flex-wrap gap-2"><Button loading={busy} disabled={note.trim().length < 3 || bankReference.trim().length < 3} onClick={() => void decide('CONFIRM')}>Confirm receipt and credit</Button><Button variant="secondary" disabled={busy || note.trim().length < 3} onClick={() => void decide('REJECT')}>Reject</Button></div>
      </div>}
    </div>)}
  </Card>;
}
