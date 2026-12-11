'use client';

import { useState, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { formatZAR, type XtraBalance } from '@xtra/shared';
import { Modal } from '@xtra/ui';

export function SpendingPowerBreakdown({ balance, className = '', children }: { balance?: XtraBalance; className?: string; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const total = balance?.xtraBalanceCents;
  const fullBalance = balance ? balance.balanceCents ?? balance.xtraBalanceCents + (balance.pendingWalletCents ?? 0) : undefined;
  const hasPending = (balance?.pendingWalletCents ?? 0) > 0;
  return <>
    <div
      role={hasPending ? 'button' : undefined}
      tabIndex={hasPending ? 0 : undefined}
      onKeyDown={event => { if (hasPending && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); setOpen(true); } }}
      onClick={() => { if (hasPending) setOpen(true); }}
      aria-label={hasPending ? `View spending power and pending balance details${total === undefined ? '' : `, ${formatZAR(total)}`}` : undefined}
      aria-disabled={!hasPending}
      className={`group flex items-center justify-between gap-3 rounded-xl text-left ${hasPending ? 'cursor-pointer transition hover:bg-purple-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8c00cf]' : ''} ${!balance ? 'opacity-70' : ''} ${className}`}
    >
      {children ?? <><span className="min-w-0"><span className="block text-xs text-muted">Spending power</span><strong className="block truncate font-black tabular-nums text-[#1b1030]">{fullBalance === undefined ? '—' : formatZAR(fullBalance)}</strong><span className="mt-0.5 block truncate text-[10px] leading-tight text-muted">Available: <strong className="font-extrabold tabular-nums">{total === undefined ? '—' : formatZAR(total)}</strong></span></span>{hasPending && <ChevronRight size={16} className="shrink-0 text-[#7100ad]" aria-hidden />}</>}
    </div>
    <Modal open={open} onClose={() => setOpen(false)} title="Spending power">
      {balance && <div className="space-y-3">
        <div className="rounded-2xl border border-[#eadcf3] bg-[#fbf7ff] p-3">
          <div className="flex items-baseline justify-between gap-3 border-b border-[#dfc8ee] pb-2">
            <span className="text-xs font-semibold text-muted">Bal.</span>
            <strong className="text-xl font-black tabular-nums text-[#7100ad]">{formatZAR(fullBalance ?? 0)}</strong>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2">
            <SummaryLine label="Available now" value={formatZAR(balance.xtraBalanceCents)} tone="green" />
            <SummaryLine label="Wallet funds" value={formatZAR(balance.walletCents)} />
            {(balance.pendingWalletCents ?? 0) > 0 && <SummaryLine label="Pending reconciliation" value={formatZAR(balance.pendingWalletCents ?? 0)} tone="amber" />}
            {balance.creditCents > 0 && <SummaryLine label="Lender offers" value={formatZAR(balance.creditCents)} />}
          </div>
        </div>
        {balance.offers.filter(offer => (offer.spendableCents ?? 0) > 0).length > 0 && <div>
          <h3 className="mb-1.5 text-xs font-bold uppercase tracking-wide text-muted">Offers by lender</h3>
          <ul className="divide-y divide-line rounded-xl border border-line px-3">
            {balance.offers.filter(offer => (offer.spendableCents ?? 0) > 0).map(offer => <li key={offer.offerId} className="flex min-h-10 items-center justify-between gap-3 py-1.5 text-sm">
              <span className="min-w-0 truncate font-medium">{offer.lenderName}<span className="font-normal text-muted"> · {offer.termMonths} mo</span></span>
              <strong className="shrink-0 tabular-nums text-[#7100ad]">{formatZAR(offer.spendableCents ?? 0)}</strong>
            </li>)}
          </ul>
        </div>}
        <p className="text-[11px] leading-snug text-muted">Pending deposits are included in Bal. but can’t be spent until confirmed. Lender offers are credit, not wallet cash.</p>
      </div>}
    </Modal>
  </>;
}

function SummaryLine({ label, value, tone = 'default' }: { label: string; value: string; tone?: 'default' | 'green' | 'amber' }) {
  const color = tone === 'green' ? 'text-emerald-800' : tone === 'amber' ? 'text-amber-800' : 'text-ink';
  return <div className={`min-w-0 ${color}`}><span className="block truncate text-[10px] leading-tight text-muted">{label}</span><strong className="block truncate text-xs font-bold tabular-nums">{value}</strong></div>;
}
