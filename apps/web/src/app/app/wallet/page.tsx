'use client';

import { MerchantPayments } from '../../../components/merchant-payments';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Banknote, Plus, QrCode, RefreshCw, Wallet } from 'lucide-react';
import { formatZAR } from '@xtra/shared';
import { Alert, Button, Card, Modal, StatusBadge, WalletTopUp, WalletTransferView, useApi, useAuth, useLaunchStatus } from '@xtra/ui';
import { SpendingPowerBreakdown } from '@/components/SpendingPowerBreakdown';

type Deposit = {
  id: string;
  amount_cents: number;
  reference: string;
  status: string;
  created_at: string;
};
type WalletTransfer = { id: string; reference: string; amount_cents: number; created_at: string; direction: 'SENT' | 'RECEIVED'; other_party: string };

export default function WalletPage() {
  const { me } = useAuth();
  const wallet = useApi(c => c.request<{ walletCents: number; availableBalanceCents: number; pendingCents: number; walletBalanceCents: number; deposits: Deposit[] }>('GET', '/me/wallet/deposits'), [me?.id]);
  const spending = useApi(c => c.consumer.balance(), [me?.id]);
  const transfers = useApi(c => c.request<WalletTransfer[]>('GET', '/me/wallet/transfers'), [me?.id]);
  const launch = useLaunchStatus();
  const [action, setAction] = useState<'top-up' | 'transfer' | 'merchant' | null>(null);
  useEffect(() => {
    const refresh = () => { if (!document.hidden) { void wallet.reload(); void transfers.reload(); void spending.reload(); } };
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [wallet.reload, transfers.reload, spending.reload]);

  const balance = wallet.data?.availableBalanceCents ?? wallet.data?.walletCents ?? me?.walletBalanceCents;
  return <section className="mx-auto w-full max-w-xl space-y-4" aria-labelledby="wallet-title">
    <div className="flex items-center justify-between gap-2">
      <h1 id="wallet-title" className="text-2xl font-black text-[#1b1030]">My wallet</h1>
      <Button type="button" size="sm" variant="secondary" loading={wallet.loading} onClick={() => void wallet.reload()}>
        <RefreshCw size={15} aria-hidden /> Refresh
      </Button>
    </div>
    <div className="space-y-2 rounded-[24px] bg-gradient-to-br from-[#4c146e] to-[#7100ad] p-5 text-white shadow-lg">
      <Wallet size={23} aria-hidden />
      <p className="text-sm font-semibold text-white/85">Available balance</p>
      <p className="break-words text-3xl font-black tabular-nums">{balance === undefined ? (wallet.error ? 'Unavailable' : 'Loading…') : formatZAR(balance)}</p>
    </div>
    <Card className="space-y-2"><div className="flex items-center justify-between gap-3 text-sm"><span>Wallet balance</span><strong className="tabular-nums">{formatZAR(wallet.data?.walletBalanceCents ?? balance ?? 0)}</strong></div>{(wallet.data?.pendingCents ?? 0) > 0 && <div className="flex items-center justify-between rounded-lg bg-amber-100 px-3 py-2 text-sm text-amber-950"><span>Pending reconciliation</span><strong className="tabular-nums">{formatZAR(wallet.data?.pendingCents ?? 0)}</strong></div>}<div className="border-t border-line pt-2"><SpendingPowerBreakdown balance={spending.data} className="w-full px-2 py-2" /></div></Card>
    {wallet.error && <Alert tone="amber">{wallet.error} Select Refresh to try again.</Alert>}
    <div className="flex flex-wrap gap-2">
      <Button type="button" onClick={() => setAction('top-up')}><Plus size={17} aria-hidden /> Top up wallet</Button>
      {launch?.walletTransfers === 'LIVE' ? <Link href="/app/wallet/scan" className="inline-flex min-h-11 items-center gap-2 rounded-full border border-[#e8d9f3] bg-white px-4 py-2 text-sm font-semibold text-[#7100ad]"><QrCode size={17} aria-hidden /> Pay by QR</Link> : <span aria-disabled="true" className="inline-flex min-h-11 items-center gap-2 rounded-full border border-[#e8d9f3] bg-white px-4 py-2 text-sm font-semibold text-muted"><QrCode size={17} aria-hidden /> Pay by QR · Coming soon</span>}
      <Link href="/app/wallet/receive" className="inline-flex min-h-11 items-center gap-2 rounded-full border border-[#e8d9f3] bg-white px-4 py-2 text-sm font-semibold text-[#7100ad]"><Wallet size={17} aria-hidden /> Receive money</Link>
      <Button type="button" variant="secondary" onClick={() => setAction('transfer')}><Banknote size={17} aria-hidden /> Bank transfers</Button>
      <Button type="button" variant="secondary" onClick={() => setAction('merchant')}>Pay a merchant</Button>
    </div>
    <Card>
      <h2 className="mb-2 text-lg font-bold">Recent deposits</h2>
      {wallet.data?.deposits.length === 0 && <p className="text-sm text-muted">No deposits yet.</p>}
      {!wallet.data && <p className="text-sm text-muted">{wallet.error ? 'Deposit history is unavailable.' : 'Loading deposits…'}</p>}
      <ul className="divide-y divide-line">
        {wallet.data?.deposits.map(deposit => <li key={deposit.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
          <div className="min-w-0"><strong className="block break-all">{deposit.reference}</strong><time className="text-xs text-muted" dateTime={deposit.created_at}>{new Date(deposit.created_at).toLocaleDateString('en-ZA')}</time></div>
          <div className="flex items-center gap-2"><strong>{formatZAR(deposit.amount_cents)}</strong><StatusBadge status={deposit.status}/></div>
        </li>)}
      </ul>
    </Card>
    <Card>
      <div className="mb-2 flex items-center justify-between"><h2 className="text-lg font-bold">Wallet payments</h2>{launch?.walletTransfers === 'LIVE' && <Link href="/app/wallet/send" className="inline-flex items-center gap-1 text-xs font-bold text-[#7100ad]">Send <ArrowRight size={14} /></Link>}</div>
      {transfers.loading && !transfers.data && <p className="text-sm text-muted">Loading payments…</p>}
      {transfers.error && <p className="text-sm text-muted">Payment history is unavailable.</p>}
      {transfers.data?.length === 0 && <p className="text-sm text-muted">No wallet payments yet.</p>}
      <ul className="divide-y divide-line">{transfers.data?.map(t => <li key={t.id} className="flex items-center justify-between gap-3 py-2 text-sm"><span className="min-w-0"><strong className="block truncate">{t.direction === 'RECEIVED' ? 'From' : 'To'} {t.other_party}</strong><span className="text-xs text-muted">{t.reference} · {new Date(t.created_at).toLocaleDateString('en-ZA')}</span></span><strong className={t.direction === 'RECEIVED' ? 'shrink-0 text-emerald-700' : 'shrink-0'}>{t.direction === 'RECEIVED' ? '+' : '−'}{formatZAR(t.amount_cents)}</strong></li>)}</ul>
    </Card>
    <Modal open={action !== null} title={action === 'top-up' ? 'Top up wallet' : action === 'merchant' ? 'Pay a merchant' : 'Bank transfers'} onClose={() => {
      setAction(null);
      void wallet.reload();
    }}>
      {action === 'top-up' && <WalletTopUp />}
      {action === 'merchant' && <MerchantPayments onChange={() => void wallet.reload()} />}
      {action === 'transfer' && <WalletTransferView />}
    </Modal>
  </section>;
}
