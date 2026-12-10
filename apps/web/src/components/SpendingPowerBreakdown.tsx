'use client';

import { useState, type ReactNode } from 'react';
import { ChevronRight, Info } from 'lucide-react';
import { formatZAR, type XtraBalance } from '@xtra/shared';
import { Modal } from '@xtra/ui';

export function SpendingPowerBreakdown({ balance, className = '', children }: { balance?: XtraBalance; className?: string; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const total = balance?.xtraBalanceCents;
  return <>
    <div
      role="button"
      tabIndex={balance ? 0 : -1}
      onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); if (balance) setOpen(true); } }}
      onClick={() => { if (balance) setOpen(true); }}
      aria-label={`View spending power breakdown${total === undefined ? '' : `, ${formatZAR(total)}`}`}
      aria-disabled={!balance}
      className={`group flex items-center justify-between gap-3 rounded-xl text-left transition hover:bg-purple-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8c00cf] ${!balance ? 'cursor-wait opacity-70' : 'cursor-pointer'} ${className}`}
    >
      {children ?? <><span className="min-w-0"><span className="block text-xs text-muted">Spending power</span><strong className="block truncate font-black tabular-nums text-[#1b1030]">{total === undefined ? '—' : formatZAR(total)}</strong></span><span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-[#7100ad]"><Info size={15} aria-hidden /><span className="sr-only">See breakdown</span><ChevronRight size={16} aria-hidden /></span></>}
    </div>
    <Modal open={open} onClose={() => setOpen(false)} title="Your spending power">
      {balance && <div className="space-y-4">
        <p className="text-sm text-muted">Here’s what makes up the amount available to spend.</p>
        <div className="space-y-3 rounded-2xl border border-[#eadcf3] bg-[#fbf7ff] p-4">
          <div className="flex items-center justify-between gap-3 text-sm"><span>Wallet balance</span><strong className="tabular-nums">{formatZAR(balance.walletBalanceCents ?? balance.walletCents)}</strong></div>
          <div className="flex items-center justify-between gap-3 text-sm text-emerald-800"><span>Available wallet balance</span><strong className="tabular-nums">{formatZAR(balance.availableBalanceCents ?? balance.walletCents)}</strong></div>
          {(balance.pendingWalletCents ?? 0) > 0 && <div className="flex items-center justify-between gap-3 rounded-lg bg-amber-100 px-3 py-2 text-sm text-amber-950"><span>Pending reconciliation</span><strong className="tabular-nums">{formatZAR(balance.pendingWalletCents ?? 0)}</strong></div>}
          <div className="flex items-center justify-between gap-3 text-sm"><span>Matched lender offers</span><strong className="tabular-nums">{formatZAR(balance.creditCents)}</strong></div>
          <div className="border-t border-[#dfc8ee] pt-3"><div className="flex items-center justify-between gap-3"><strong>Total spending power</strong><strong className="text-lg font-black tabular-nums text-[#7100ad]">{formatZAR(balance.xtraBalanceCents)}</strong></div></div>
        </div>
        {balance.offers.filter(offer => (offer.spendableCents ?? 0) > 0).length > 0 ? <div>
          <h3 className="mb-2 text-sm font-bold">Lender offers included</h3>
          <ul className="divide-y divide-line rounded-xl border border-line px-3">
            {balance.offers.filter(offer => (offer.spendableCents ?? 0) > 0).map(offer => <li key={offer.offerId} className="flex items-center justify-between gap-3 py-3 text-sm">
              <span className="min-w-0"><strong className="block truncate">{offer.lenderName}</strong><span className="block truncate text-xs text-muted">{offer.offerName} · {offer.termMonths} months</span></span>
              <strong className="shrink-0 tabular-nums">{formatZAR(offer.spendableCents ?? 0)}</strong>
            </li>)}
          </ul>
        </div> : <p className="text-xs text-muted">No matched lender credit is included right now.</p>}
        <p className="text-xs leading-relaxed text-muted">Lender credit is an eligible offer amount, not cash already held in your wallet. Loan terms apply when you use it.</p>
      </div>}
    </Modal>
  </>;
}
