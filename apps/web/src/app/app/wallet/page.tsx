'use client';

import { MerchantPayments } from '../../../components/merchant-payments';
import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ArrowDownLeft, ArrowUpRight, Banknote, Check, ChevronDown, ChevronRight, Clock3, Copy, MoreHorizontal, Plus, QrCode, ReceiptText, RefreshCw, Share2, Wallet } from 'lucide-react';
import { formatZAR } from '@xtra/shared';
import { Alert, BottomSheet, Button, Card, Modal, StatusBadge, WalletTopUp, WalletTopUpCelebration, WalletTransferView, useApi, useAuth, useLaunchStatus, type WalletTopUpSuccess } from '@xtra/ui';
import { SpendingPowerBreakdown } from '@/components/SpendingPowerBreakdown';

type Deposit = { id: string; amount_cents: number; reference: string; status: string; created_at: string; note?: string; decided_at?: string | null };
type WalletDetails = { walletCents: number; availableBalanceCents: number; pendingCents: number; walletBalanceCents: number; deposits: Deposit[]; bankDetails: string | null };
type WalletTransfer = { id: string; reference: string; amount_cents: number; created_at: string; direction: 'SENT' | 'RECEIVED'; other_party: string };
type Sheet = 'top-up' | 'transfer' | 'merchant' | 'more' | 'history' | 'bank-link' | null;

export default function WalletPage() {
  const { me } = useAuth();
  const wallet = useApi(c => c.request<WalletDetails>('GET', '/me/wallet/deposits'), [me?.id]);
  const spending = useApi(c => c.consumer.balance(), [me?.id]);
  const transfers = useApi(c => c.request<WalletTransfer[]>('GET', '/me/wallet/transfers'), [me?.id]);
  const launch = useLaunchStatus();
  const [sheet, setSheet] = useState<Sheet>(null);
  const [linkRequestId, setLinkRequestId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<'deposits' | 'payments' | null>('payments');
  const [topUpSuccess, setTopUpSuccess] = useState<WalletTopUpSuccess | null>(null);
  const [selectedDeposit, setSelectedDeposit] = useState<Deposit | null>(null);
  const [shareStatus, setShareStatus] = useState<'idle' | 'shared' | 'copied' | 'error'>('idle');
  useEffect(() => {
    const url = new URL(window.location.href);
    const requestId = url.searchParams.get('linkBankRequest');
    if (!requestId) return;
    setLinkRequestId(requestId);
    setSheet('bank-link');
    url.searchParams.delete('linkBankRequest');
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
  }, []);
  useEffect(() => {
    const refresh = () => { if (!document.hidden) { void wallet.reload(); void transfers.reload(); void spending.reload(); } };
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener('focus', refresh);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, [wallet.reload, transfers.reload, spending.reload]);

  const total = wallet.data?.walletBalanceCents ?? wallet.data?.walletCents ?? me?.walletBalanceCents ?? 0;
  const available = wallet.data?.availableBalanceCents ?? total;
  const pending = wallet.data?.pendingCents ?? 0;
  const deposits = wallet.data?.deposits ?? [];
  const pendingDeposit = selectedDeposit?.status === 'PENDING';
  const depositPaymentText = selectedDeposit && wallet.data?.bankDetails
    ? `XTRA-CASH wallet deposit\nAmount: ${formatZAR(selectedDeposit.amount_cents)}\nReference: ${selectedDeposit.reference}\n\n${wallet.data.bankDetails}`
    : '';
  async function shareDepositDetails() {
    if (!depositPaymentText) return;
    try {
      if (navigator.share) {
        await navigator.share({ title: 'XTRA-CASH deposit details', text: depositPaymentText });
        setShareStatus('shared');
      } else {
        await navigator.clipboard.writeText(depositPaymentText);
        setShareStatus('copied');
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      try { await navigator.clipboard.writeText(depositPaymentText); setShareStatus('copied'); }
      catch { setShareStatus('error'); }
    }
  }
  const payments = transfers.data ?? [];
  const title = sheet === 'top-up' ? 'Add funds' : sheet === 'bank-link' ? 'Link bank account' : sheet === 'transfer' ? 'Bank transfer' : sheet === 'merchant' ? 'Pay merchant' : sheet === 'history' ? 'Wallet activity' : 'More wallet actions';
  const actionTile = (icon: ReactNode, label: string, onClick: () => void, disabled = false) => <button type="button" disabled={disabled} onClick={onClick} className="flex min-h-[72px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-[#eadcf3] bg-white px-2 py-2 text-xs font-bold text-[#42145f] shadow-sm transition hover:border-[#a617d3] hover:bg-[#fbf6ff] disabled:opacity-55"><span className="grid h-8 w-8 place-items-center rounded-xl bg-[#f4e7fb] text-[#8200c5]">{icon}</span>{label}{disabled && <span className="text-[9px] font-semibold text-amber-800">Coming soon</span>}</button>;

  return <section className="mx-auto w-full max-w-xl space-y-3 pb-4" aria-labelledby="wallet-title">
    <div className="flex items-center justify-between gap-2">
      <div><h1 id="wallet-title" className="text-xl font-black text-[#32144e]">Wallet</h1><p className="text-xs text-muted">Cash, offers and activity</p></div>
      <button type="button" aria-label="Refresh wallet" className="grid h-10 w-10 place-items-center rounded-full bg-white text-[#7100ad] shadow-sm" onClick={() => { void wallet.reload(); void spending.reload(); void transfers.reload(); }}><RefreshCw size={17} className={wallet.loading ? 'animate-spin' : ''} /></button>
    </div>

    <Card className="overflow-hidden border-0 bg-gradient-to-br from-[#32144e] via-[#5c2394] to-[#8500bb] p-0 text-white shadow-lg">
      <div className="flex items-start justify-between gap-3 px-4 pb-3 pt-4">
        <div className="min-w-0"><p className="text-xs font-semibold text-white/75">Wallet balance</p><p className="mt-0.5 truncate text-[clamp(1.5rem,8vw,1.875rem)] font-black tabular-nums">{wallet.loading && !wallet.data ? '…' : formatZAR(total)}</p><p className="mt-1 text-[clamp(.65rem,3vw,.75rem)] text-white/85">Available <strong className="text-white">{formatZAR(available)}</strong>{pending > 0 && <span className="ml-2 text-amber-200">· {formatZAR(pending)} pending</span>}</p></div>
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-white/15"><Wallet size={22} /></span>
      </div>
      <div className="mx-4 mb-3 rounded-xl border border-white/15 bg-white/10 p-2.5">
        <SpendingPowerBreakdown balance={spending.data} className="w-full text-white" children={<span className="flex items-center justify-between gap-2"><span><span className="block text-[10px] font-semibold text-white/75">Spending power</span><strong className="text-sm font-extrabold">{spending.data ? formatZAR(spending.data.balanceCents ?? spending.data.xtraBalanceCents + (spending.data.pendingWalletCents ?? 0)) : '…'}</strong><span className="ml-2 text-[10px] text-white/75">Available: <b className="text-white">{spending.data ? formatZAR(spending.data.xtraBalanceCents) : '…'}</b></span></span>{((spending.data?.pendingWalletCents ?? 0) > 0 || (spending.data?.offers.some(o => (o.spendableCents ?? 0) > 0) ?? false)) && <ChevronDown size={16} className="shrink-0" />}</span>} />
      </div>
      <div className="flex items-center justify-between gap-3 border-t border-white/15 px-4 py-2 text-[10px] text-white/75"><span>{pending > 0 ? 'Pending funds clear after confirmation' : 'Your wallet at a glance'}</span><button type="button" onClick={() => setSheet('history')} className="font-bold text-white underline underline-offset-2">Activity</button></div>
    </Card>

    {wallet.error && <Alert tone="amber">Wallet could not refresh. Tap refresh to retry.</Alert>}

    <div className="grid grid-cols-4 gap-2">
      {actionTile(<Plus size={19} />, 'Add funds', () => setSheet('top-up'), launch?.walletTopups !== 'LIVE')}
      {launch?.walletTransfers === 'LIVE' ? <Link href="/app/wallet/scan" className="flex min-h-[72px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-[#eadcf3] bg-white px-2 py-2 text-xs font-bold text-[#42145f] shadow-sm"><span className="grid h-8 w-8 place-items-center rounded-xl bg-[#f4e7fb] text-[#8200c5]"><QrCode size={19} /></span>Pay</Link> : actionTile(<QrCode size={19} />, 'Pay', () => {}, true)}
      {launch?.walletTransfers === 'LIVE' ? <Link href="/app/wallet/receive" className="flex min-h-[72px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-[#eadcf3] bg-white px-2 py-2 text-xs font-bold text-[#42145f] shadow-sm"><span className="grid h-8 w-8 place-items-center rounded-xl bg-[#f4e7fb] text-[#8200c5]"><ArrowDownLeft size={19} /></span>Receive</Link> : actionTile(<ArrowDownLeft size={19} />, 'Receive', () => {}, true)}
      {actionTile(<MoreHorizontal size={20} />, 'More', () => setSheet('more'))}
    </div>

    <Card className="space-y-1.5 p-3">
      <div className="flex items-center justify-between gap-2"><h2 className="text-sm font-extrabold text-[#32144e]">Recent activity</h2><button type="button" onClick={() => setSheet('history')} className="text-xs font-bold text-[#7100ad]">View all <ArrowUpRight size={13} className="inline" /></button></div>
      {payments.slice(0, 2).map(t => <div key={`p-${t.id}`} className="flex min-h-10 items-center justify-between gap-2 border-t border-line py-1.5 text-xs"><span className="flex min-w-0 items-center gap-2"><span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full ${t.direction === 'RECEIVED' ? 'bg-emerald-50 text-emerald-700' : 'bg-[#f4e7fb] text-[#7100ad]'}`}>{t.direction === 'RECEIVED' ? <ArrowDownLeft size={15} /> : <ArrowUpRight size={15} />}</span><span className="min-w-0"><b className="block truncate">{t.direction === 'RECEIVED' ? 'From' : 'To'} {t.other_party}</b><span className="text-[10px] text-muted">{new Date(t.created_at).toLocaleDateString('en-ZA')}</span></span></span><strong className={t.direction === 'RECEIVED' ? 'shrink-0 text-emerald-700' : 'shrink-0'}>{t.direction === 'RECEIVED' ? '+' : '−'}{formatZAR(t.amount_cents)}</strong></div>)}
      {deposits.slice(0, Math.max(0, 2 - payments.slice(0, 2).length)).map(d => <button type="button" key={`d-${d.id}`} onClick={() => setSelectedDeposit(d)} className="flex min-h-10 w-full items-center justify-between gap-2 border-t border-line py-1.5 text-left text-xs"><span className="flex min-w-0 items-center gap-2"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-amber-50 text-amber-700"><Clock3 size={15} /></span><span className="min-w-0"><b className="block truncate">Wallet top-up</b><span className="text-[10px] text-muted">{d.reference}</span></span></span><span className="flex shrink-0 items-center gap-1.5"><strong>{formatZAR(d.amount_cents)}</strong><StatusBadge status={d.status} /><ChevronRight size={15} className="text-muted" /></span></button>)}
      {!payments.length && !deposits.length && <p className="border-t border-line py-2 text-xs text-muted">No transactions yet.</p>}
    </Card>

    <BottomSheet open={sheet !== null} title={title} onClose={() => { setSheet(null); void wallet.reload(); }}>
      {sheet === 'top-up' && <WalletTopUp onComplete={success => { setSheet(null); void wallet.reload(); void spending.reload(); if (success) window.setTimeout(() => setTopUpSuccess(success), 350); }} />}
      {sheet === 'bank-link' && <WalletTopUp onlyBankLink requestId={linkRequestId} onComplete={success => { setSheet(null); void wallet.reload(); if (success) window.setTimeout(() => setTopUpSuccess(success), 350); }} />}
      {sheet === 'transfer' && <WalletTransferView />}
      {sheet === 'merchant' && <MerchantPayments onChange={() => void wallet.reload()} />}
      {sheet === 'more' && <div className="grid gap-2 pb-2">
        <button type="button" onClick={() => setSheet('transfer')} className="flex items-center gap-3 rounded-xl border border-line p-3 text-left"><span className="grid h-9 w-9 place-items-center rounded-xl bg-[#f4e7fb] text-[#7100ad]"><Banknote size={19} /></span><span><b className="block text-sm">Bank transfer</b><span className="text-xs text-muted">Move available cash to your account</span></span><ArrowUpRight size={16} className="ml-auto text-muted" /></button>
        <button type="button" onClick={() => setSheet('merchant')} className="flex items-center gap-3 rounded-xl border border-line p-3 text-left"><span className="grid h-9 w-9 place-items-center rounded-xl bg-[#f4e7fb] text-[#7100ad]"><ReceiptText size={19} /></span><span><b className="block text-sm">Pay a merchant</b><span className="text-xs text-muted">Use your wallet balance</span></span><ArrowUpRight size={16} className="ml-auto text-muted" /></button>
        {launch?.walletTransfers === 'LIVE' && <Link href="/app/wallet/send" onClick={() => setSheet(null)} className="flex items-center gap-3 rounded-xl border border-line p-3"><span className="grid h-9 w-9 place-items-center rounded-xl bg-[#f4e7fb] text-[#7100ad]"><ArrowUpRight size={19} /></span><span><b className="block text-sm">Send to a wallet</b><span className="text-xs text-muted">Pay by mobile, email or QR</span></span><ArrowUpRight size={16} className="ml-auto text-muted" /></Link>}
        <button type="button" onClick={() => setSheet('history')} className="flex items-center gap-3 rounded-xl border border-line p-3 text-left"><span className="grid h-9 w-9 place-items-center rounded-xl bg-[#f4e7fb] text-[#7100ad]"><Clock3 size={19} /></span><span><b className="block text-sm">Activity</b><span className="text-xs text-muted">Deposits and wallet payments</span></span><ArrowUpRight size={16} className="ml-auto text-muted" /></button>
      </div>}
      {sheet === 'history' && <div className="space-y-2 pb-2">
        <button type="button" onClick={() => setExpanded(expanded === 'payments' ? null : 'payments')} className="flex w-full items-center justify-between rounded-xl bg-[#f8f2fc] px-3 py-3 text-left"><span className="flex items-center gap-2 text-sm font-bold"><ArrowUpRight size={16} className="text-[#7100ad]" />Payments <span className="text-xs font-medium text-muted">{payments.length}</span></span><ChevronDown size={17} className={`transition-transform ${expanded === 'payments' ? 'rotate-180' : ''}`} /></button>
        {expanded === 'payments' && <div className="divide-y divide-line rounded-xl border border-line px-3">{payments.length ? payments.map(t => <div key={t.id} className="flex items-center justify-between gap-3 py-2.5 text-sm"><span className="min-w-0"><b className="block truncate">{t.direction === 'RECEIVED' ? 'From' : 'To'} {t.other_party}</b><span className="text-[10px] text-muted">{t.reference} · {new Date(t.created_at).toLocaleDateString('en-ZA')}</span></span><b className={t.direction === 'RECEIVED' ? 'shrink-0 text-emerald-700' : 'shrink-0'}>{t.direction === 'RECEIVED' ? '+' : '−'}{formatZAR(t.amount_cents)}</b></div>) : <p className="py-3 text-xs text-muted">No payments yet.</p>}</div>}
        <button type="button" onClick={() => setExpanded(expanded === 'deposits' ? null : 'deposits')} className="flex w-full items-center justify-between rounded-xl bg-[#f8f2fc] px-3 py-3 text-left"><span className="flex items-center gap-2 text-sm font-bold"><Plus size={16} className="text-[#7100ad]" />Deposits <span className="text-xs font-medium text-muted">{deposits.length}</span></span><ChevronDown size={17} className={`transition-transform ${expanded === 'deposits' ? 'rotate-180' : ''}`} /></button>
        {expanded === 'deposits' && <div className="divide-y divide-line rounded-xl border border-line px-3">{deposits.length ? deposits.map(d => <button type="button" key={d.id} onClick={() => setSelectedDeposit(d)} className="flex w-full items-center justify-between gap-3 py-2.5 text-left text-sm"><span className="min-w-0"><b className="block truncate">{d.reference}</b><span className="text-[10px] text-muted">{new Date(d.created_at).toLocaleDateString('en-ZA')}</span></span><span className="flex shrink-0 items-center gap-2"><b>{formatZAR(d.amount_cents)}</b><StatusBadge status={d.status} /><ChevronRight size={15} className="text-muted" /></span></button>) : <p className="py-3 text-xs text-muted">No deposits yet.</p>}</div>}
      </div>}
    </BottomSheet>
    <WalletTopUpCelebration success={topUpSuccess} onClose={() => setTopUpSuccess(null)} />
    <Modal open={!!selectedDeposit} onClose={() => { setSelectedDeposit(null); setShareStatus('idle'); }} title="Top-up details">
      {selectedDeposit && <div className="space-y-3 text-sm"><div className="flex items-center justify-between rounded-xl bg-[#f8f2fc] p-3"><span className="text-muted">Amount</span><strong className="text-lg">{formatZAR(selectedDeposit.amount_cents)}</strong></div><Detail label="Status"><StatusBadge status={selectedDeposit.status} /></Detail><Detail label="Reference">{selectedDeposit.reference}</Detail><Detail label="Requested">{new Date(selectedDeposit.created_at).toLocaleString('en-ZA')}</Detail>{selectedDeposit.decided_at && <Detail label="Updated">{new Date(selectedDeposit.decided_at).toLocaleString('en-ZA')}</Detail>}{selectedDeposit.note && <Detail label="Note">{selectedDeposit.note}</Detail>}
        {pendingDeposit && <div className="space-y-2 rounded-xl border border-violet-100 bg-[#fbf7ff] p-3"><div className="flex items-center gap-2 font-bold text-[#42145f]"><Banknote size={17} /> EFT payment details</div>{wallet.data?.bankDetails ? <><p className="whitespace-pre-wrap text-xs leading-relaxed text-ink">{wallet.data.bankDetails}</p><p className="text-xs text-muted">Use this request’s reference so we can match your payment.</p><Button type="button" variant="secondary" className="w-full" onClick={() => void shareDepositDetails()}>{shareStatus === 'copied' ? <Check className="mr-1.5 h-4 w-4" /> : shareStatus === 'shared' ? <Check className="mr-1.5 h-4 w-4" /> : <Share2 className="mr-1.5 h-4 w-4" />}{shareStatus === 'copied' ? 'Details copied' : shareStatus === 'shared' ? 'Shared' : 'Share bank details'}<Copy className="ml-auto h-3.5 w-3.5 opacity-60" /></Button>{shareStatus === 'error' && <p role="status" className="text-xs text-red-700">Could not share details. Please try again.</p>}</> : <p className="text-xs text-muted">Bank payment details are temporarily unavailable. Please try again later.</p>}</div>}
      </div>}
    </Modal>
  </section>;
}

function Detail({ label, children }: { label: string; children: ReactNode }) { return <div className="flex items-start justify-between gap-3 border-b border-line pb-2"><span className="text-muted">{label}</span><span className="text-right font-semibold">{children}</span></div>; }
