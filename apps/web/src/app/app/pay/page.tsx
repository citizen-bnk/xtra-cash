'use client';

import Link from 'next/link';
import { useCallback, useState, type ReactNode } from 'react';
import { ArrowDownLeft, ArrowUpRight, Banknote, CreditCard, Ellipsis, Plus, ReceiptText, ScanLine, Wallet } from 'lucide-react';
import { formatZAR } from '@xtra/shared';
import type { LaunchFeature } from '@xtra/shared';
import { Alert, BottomSheet, Button, Card, Loading, WalletTopUp, WalletTopUpCelebration, useApi, useLaunchStatus, type WalletTopUpSuccess } from '@xtra/ui';
import { SpendingPowerBreakdown } from '@/components/SpendingPowerBreakdown';

type Sheet = 'top-up' | 'more' | null;

export default function PayPage() {
  const balance = useApi(c => c.consumer.balance());
  const launch = useLaunchStatus();
  const [sheet, setSheet] = useState<Sheet>(null);
  const [topUpSuccess, setTopUpSuccess] = useState<WalletTopUpSuccess | null>(null);
  const closeSuccess = useCallback(() => setTopUpSuccess(null), []);
  const wallet = balance.data?.walletCents;
  const available = balance.data?.xtraBalanceCents;
  const actionTile = (icon: ReactNode, label: string, href?: string, onClick?: () => void, disabled = false) => {
    const content = <><span className="grid h-8 w-8 place-items-center rounded-xl bg-[#f4e7fb] text-[#8200c5]">{icon}</span>{label}</>;
    const style = 'flex min-h-[72px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-[#eadcf3] bg-white px-2 py-2 text-xs font-bold text-[#42145f] shadow-sm transition hover:border-[#a617d3] hover:bg-[#fbf6ff]';
    if (disabled) return <div aria-disabled="true" className={`${style} opacity-50`}>{content}<span className="text-[9px] font-semibold text-muted">Coming soon</span></div>;
    if (href) return <Link href={href} className={style}>{content}</Link>;
    return <button type="button" onClick={onClick} className={style}>{content}</button>;
  };
  const extraAction = (icon: ReactNode, label: string, href: string, feature: LaunchFeature) => {
    const mode = launch?.[feature] ?? 'LIVE';
    if (mode === 'HIDDEN') return null;
    const content = <><span className="grid h-9 w-9 place-items-center rounded-xl bg-[#f4e7fb] text-[#7100ad]">{icon}</span><span className="flex-1 text-sm font-bold">{label}</span>{mode === 'LIVE' ? <ArrowUpRight size={16} className="text-muted" /> : <span className="text-[10px] font-bold text-amber-800">{mode === 'MAINTENANCE' ? 'Paused' : 'Soon'}</span>}</>;
    const className = `flex min-h-12 items-center gap-3 rounded-xl border border-line p-3 ${mode === 'LIVE' ? '' : 'opacity-60'}`;
    return mode === 'LIVE' ? <Link key={href} href={href} onClick={() => setSheet(null)} className={className}>{content}</Link> : <div key={href} aria-disabled="true" className={className}>{content}</div>;
  };

  return <section className="mx-auto w-full max-w-xl space-y-3 pb-4" aria-labelledby="pay-title">
    <header className="flex items-center justify-between gap-2">
      <div><h1 id="pay-title" className="text-xl font-black text-[#32144e]">Pay</h1><p className="text-xs text-muted">Scan, send or receive</p></div>
      <Link href="/app/wallet" className="grid h-10 w-10 place-items-center rounded-full bg-white text-[#7100ad] shadow-sm" aria-label="Open wallet"><Wallet size={18} /></Link>
    </header>

    <Card className="overflow-hidden border-0 bg-gradient-to-br from-[#32144e] via-[#5c2394] to-[#8500bb] p-0 text-white shadow-lg">
      <div className="flex items-start justify-between gap-3 px-4 pb-3 pt-4">
        <div className="min-w-0"><p className="text-xs font-semibold text-white/75">Wallet balance</p><p className="mt-0.5 truncate text-3xl font-black tabular-nums">{balance.loading && !balance.data ? '…' : formatZAR(wallet ?? 0)}</p><p className="mt-1 text-xs text-white/85">Available <strong className="text-white">{available === undefined ? '…' : formatZAR(available)}</strong></p></div>
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-white/15"><Wallet size={22} /></span>
      </div>
      <div className="mx-4 mb-3 rounded-xl border border-white/15 bg-white/10 p-2.5">
        <SpendingPowerBreakdown balance={balance.data} className="w-full text-white" children={<span className="flex items-center justify-between gap-2"><span><span className="block text-[10px] font-semibold text-white/75">Spending power</span><strong className="text-sm font-extrabold">{balance.data ? formatZAR(balance.data.balanceCents ?? balance.data.xtraBalanceCents + (balance.data.pendingWalletCents ?? 0)) : '…'}</strong><span className="ml-2 text-[10px] text-white/75">Available: <b className="text-white">{balance.data ? formatZAR(balance.data.xtraBalanceCents) : '…'}</b></span></span>{((balance.data?.pendingWalletCents ?? 0) > 0 || (balance.data?.offers.some(o => (o.spendableCents ?? 0) > 0) ?? false)) && <span aria-hidden className="text-base">›</span>}</span>} />
      </div>
    </Card>

    {balance.loading && !balance.data && <Loading />}
    {balance.error && <Alert tone="amber">Payment options could not refresh. Try again.</Alert>}

    <nav aria-label="Pay actions" className="grid grid-cols-4 gap-2">
      {actionTile(<Plus size={19} />, 'Add funds', undefined, () => setSheet('top-up'), launch?.walletTopups !== 'LIVE')}
      {actionTile(<ScanLine size={19} />, 'Scan to pay', '/scanqr/', undefined, launch?.restaurantBills !== 'LIVE')}
      {actionTile(<ArrowDownLeft size={19} />, 'Receive', launch?.walletTransfers === 'LIVE' ? '/app/wallet/receive' : undefined, undefined, launch?.walletTransfers !== 'LIVE')}
      {actionTile(<Ellipsis size={20} />, 'More', undefined, () => setSheet('more'))}
    </nav>

    <BottomSheet open={sheet !== null} title={sheet === 'top-up' ? 'Add funds' : 'More payment options'} onClose={() => { setSheet(null); void balance.reload(); }}>
      {sheet === 'top-up' && <WalletTopUp onComplete={success => { setSheet(null); void balance.reload(); if (success) window.setTimeout(() => setTopUpSuccess(success), 350); }} />}
      {sheet === 'more' && <nav aria-label="More payment options" className="grid gap-2 pb-2">
        {extraAction(<ArrowUpRight size={18} />, 'Send to a person', '/app/wallet/send', 'walletTransfers')}
        {extraAction(<Banknote size={18} />, 'Loans & repayments', '/app/loans', 'personalLoans')}
        {extraAction(<CreditCard size={18} />, 'My card', '/app/card', 'cardPayments')}
        {extraAction(<ReceiptText size={18} />, 'Receipts', '/app/receipts', 'restaurantBills')}
        <Button variant="secondary" onClick={() => { setSheet(null); void balance.reload(); }}>Done</Button>
      </nav>}
    </BottomSheet>
    <WalletTopUpCelebration success={topUpSuccess} onClose={closeSuccess} />
  </section>;
}
