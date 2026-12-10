'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, CheckCircle2, Search, Send, Wallet } from 'lucide-react';
import { formatZAR } from '@xtra/shared';
import { Alert, Button, Card, Field, Input, Loading, MoneyInput, useApi, useAuth, useLaunchStatus } from '@xtra/ui';

type Recipient = { walletAccountNumber: string; displayName: string };
type Transfer = { id: string; reference: string; amountCents: number; recipient: string; status: 'COMPLETED' };

export default function WalletSend({ initialRecipient }: { initialRecipient: string }) {
  const { client, refreshMe } = useAuth();
  const balance = useApi(c => c.consumer.balance());
  const launch = useLaunchStatus();
  const [identifier, setIdentifier] = useState(initialRecipient);
  const [recipient, setRecipient] = useState<Recipient | null>(null);
  const [amountCents, setAmountCents] = useState<number | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [transfer, setTransfer] = useState<Transfer | null>(null);
  const requestKey = useRef('');

  async function lookup(value = identifier) {
    if (!value.trim()) return;
    setWorking(true); setError(''); setRecipient(null); setTransfer(null);
    try {
      const found = await client.request<Recipient>('GET', `/me/wallet/recipient?identifier=${encodeURIComponent(value.trim())}`);
      setRecipient(found);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Wallet not found.'); }
    finally { setWorking(false); }
  }
  useEffect(() => { if (initialRecipient) void lookup(initialRecipient); /* initial QR account lookup */ }, [initialRecipient]); // eslint-disable-line react-hooks/exhaustive-deps

  async function pay() {
    if (!recipient || !amountCents || working) return;
    setWorking(true); setError('');
    requestKey.current ||= `wallet-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
    try {
      const result = await client.request<Transfer>('POST', '/me/wallet/transfers', {
        recipient: recipient.walletAccountNumber,
        amountCents,
        idempotencyKey: requestKey.current,
      });
      setTransfer(result);
      setRecipient(null);
      setIdentifier('');
      setAmountCents(null);
      requestKey.current = '';
      await balance.reload();
      await refreshMe();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Payment was not completed.'); }
    finally { setWorking(false); }
  }

  const available = balance.data?.availableBalanceCents ?? balance.data?.walletCents ?? 0;
  return <section className="mx-auto w-full max-w-xl space-y-4 pb-6">
    <header className="flex items-center gap-3"><Link href="/app/pay" className="grid h-10 w-10 place-items-center rounded-full bg-white text-[#7100ad] shadow-sm" aria-label="Back to Pay"><ArrowLeft size={20} /></Link><div><p className="text-xs font-bold uppercase tracking-[.17em] text-[#7d32a3]">Wallet payment</p><h1 className="text-2xl font-black text-[#1b1030]">Send money</h1></div></header>
    {balance.loading && !balance.data && <Loading />}
    {balance.error && <Alert tone="amber">{balance.error}</Alert>}
    <Card className="flex items-center gap-3 bg-[#f5effa]"><Wallet className="text-[#7100ad]" size={22} /><div><p className="text-xs text-muted">Available balance</p><strong className="text-lg tabular-nums">{formatZAR(available)}</strong></div></Card>
    {transfer ? <Card className="space-y-3 text-center"><CheckCircle2 className="mx-auto text-emerald-600" size={44} /><h2 className="text-xl font-black">Payment sent</h2><p className="text-sm">{formatZAR(transfer.amountCents)} sent to {transfer.recipient}.</p><p className="font-mono text-xs text-muted">{transfer.reference}</p><Button className="w-full" onClick={() => setTransfer(null)}>Make another payment</Button></Card> : <Card className="space-y-4">
      {!recipient ? <form className="space-y-3" onSubmit={event => { event.preventDefault(); void lookup(); }}><Field label="Wallet number, mobile or email"><Input autoComplete="off" value={identifier} onChange={event => { setIdentifier(event.target.value); setRecipient(null); requestKey.current = ''; }} placeholder="Scan a QR or enter their contact" /></Field><Button className="w-full" loading={working} disabled={!identifier.trim()}><Search size={16} aria-hidden /> Find wallet</Button></form> : <>
        <div className="rounded-2xl border border-[#e8d9f3] bg-[#fbf7ff] p-4"><p className="text-xs text-muted">Paying</p><p className="text-lg font-black">{recipient.displayName}</p><p className="font-mono text-xs text-muted">Wallet ···{recipient.walletAccountNumber.slice(-4)}</p><button className="mt-2 text-xs font-bold text-[#7100ad] underline" onClick={() => { setRecipient(null); setTransfer(null); setError(''); }}>Change recipient</button></div>
        <Field label="Amount"><MoneyInput cents={amountCents} onCents={value => { setAmountCents(value); requestKey.current = ''; }} required /></Field>
        {amountCents && amountCents > available && <Alert tone="red">This is more than your available balance of {formatZAR(available)}. Pending deposits and lender offers cannot be sent.</Alert>}
        <div className="rounded-xl bg-[#f7f3fa] p-3 text-sm"><div className="flex justify-between"><span>Payment amount</span><strong>{formatZAR(amountCents ?? 0)}</strong></div><p className="mt-1 text-xs text-muted">The receiver is credited as soon as you confirm.</p></div>
        {launch?.walletTransfers === 'LIVE' ? <Button className="w-full" size="lg" loading={working} disabled={!amountCents || amountCents < 100 || amountCents > available} onClick={() => void pay()}><Send size={17} aria-hidden /> Confirm payment</Button> : <Alert tone="amber">Wallet QR payments are coming soon. Available wallet funds remain safe.</Alert>}
      </>}
      {error && <Alert tone="red">{error}</Alert>}
    </Card>}
    <p className="text-center text-xs text-muted">Payments use available wallet funds only. Pending deposits are not spendable until reconciled.</p>
  </section>;
}
