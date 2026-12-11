'use client';

import { useMemo, useState } from 'react';
import { CalendarDays, Check, Minus, Plus } from 'lucide-react';
import { formatZAR } from '@xtra/shared';
import { CelebrationEffects, Modal } from '@xtra/ui';

type RepaymentChoice = 'TOMORROW' | 'NEXT_WEEK' | 'NEXT_MONTH';
const choices: { id: RepaymentChoice; label: string; days: 1 | 7 | 30 }[] = [
  { id: 'TOMORROW', label: 'Tomorrow', days: 1 },
  { id: 'NEXT_WEEK', label: 'Next Week', days: 7 },
  { id: 'NEXT_MONTH', label: 'Next Month', days: 30 },
];

export function GetXtraCash({ onRefreshOffers, onApply }: {
  onRefreshOffers?: () => Promise<void>;
  onApply: (request: { amountCents: number; repaymentDays?: 1 | 7 | 30 }) => void;
}) {
  const [open, setOpen] = useState(false);
  const [amountCents, setAmountCents] = useState(10000);
  const [choice, setChoice] = useState<RepaymentChoice | null>(null);
  const selectedDays = choices.find(item => item.id === choice)?.days;
  const dueDate = useMemo(() => {
    if (!choice) return null;
    const option = choices.find(item => item.id === choice)!;
    const date = new Date();
    date.setDate(date.getDate() + option.days);
    return date;
  }, [choice]);
  const formattedDate = dueDate ? new Intl.DateTimeFormat('en-ZA', { day: 'numeric', month: 'short', year: 'numeric' }).format(dueDate) : '';
  const apply = () => {
    if (!dueDate) return;
    setOpen(false);
    if (!selectedDays) return;
    onApply({ amountCents, repaymentDays: selectedDays });
  };
  const openRequest = async () => {
    setOpen(true);
    setChoice(null);
    await onRefreshOffers?.();
  };
  const openFullJourney = () => {
    setOpen(false);
    onApply({ amountCents });
  };

  return <>
    <button type="button" onClick={() => void openRequest()} className="inline-flex min-h-[58px] shrink-0 items-center justify-center gap-1.5 rounded-2xl bg-gradient-to-r from-[#fb9320] to-[#ed2b83] px-3 text-left text-white shadow-md shadow-purple-950/20 transition hover:brightness-105 active:scale-[.98]" aria-label="Get XTRA Cash">
      <Plus size={17} strokeWidth={3} aria-hidden />
      <span className="text-[11px] font-black leading-tight">Get XTRA<br />Cash</span>
    </button>
    <Modal open={open} onClose={() => setOpen(false)} title="Get XTRA Cash">
      <div className="relative space-y-4 overflow-hidden rounded-2xl px-1 pb-1 pt-7">
        <CelebrationEffects />
        <section>
          <h2 className="text-base font-black text-[#1b1030]">How much do you need?</h2>
          <div className="mt-2 flex items-center justify-between rounded-2xl border border-[#eadcf3] bg-[#fbf7ff] p-2">
            <button type="button" onClick={() => setAmountCents(value => Math.max(10000, value - 10000))} aria-label="Decrease amount" className="grid h-10 w-10 place-items-center rounded-xl bg-white text-[#7100ad] shadow-sm"><Minus size={18} /></button>
            <strong className="text-2xl font-black tabular-nums text-[#1b1030]">{formatZAR(amountCents)}</strong>
            <button type="button" onClick={() => setAmountCents(value => Math.min(10000000, value + 10000))} aria-label="Increase amount" className="grid h-10 w-10 place-items-center rounded-xl bg-white text-[#7100ad] shadow-sm"><Plus size={18} /></button>
          </div>
        </section>

        <section>
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-black text-[#1b1030]">When will you pay it back?</h2>
            <button type="button" onClick={openFullJourney} aria-label="Choose a date in the loan application" title="Choose another date" className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-[#e5d5ef] bg-white text-[#7100ad]"><CalendarDays size={18} /></button>
          </div>
          <div className="mt-2 grid grid-cols-3 gap-2">
            {choices.map(option => <button key={option.id} type="button" aria-pressed={choice === option.id} onClick={() => setChoice(option.id)} className={`min-h-11 rounded-xl border px-2 text-xs font-bold transition ${choice === option.id ? 'border-[#7100ad] bg-[#7100ad] text-white shadow-sm' : 'border-[#eadcf3] bg-white text-[#3c2455]'}`}>{option.label}</button>)}
          </div>
          {dueDate && <p className="mt-2 rounded-xl bg-[#f3eef7] px-3 py-2 text-xs text-[#675975]">Estimated repayment date <strong className="text-[#352044]">{formattedDate}</strong></p>}
        </section>

        <p className="text-[11px] leading-snug text-muted">Your final payment date and amount will be shown in the lender’s offer.</p>
        <div className="flex gap-2 pt-1">
          <button type="button" onClick={() => setOpen(false)} className="min-h-12 flex-1 rounded-full border border-[#d9c6e7] bg-white px-4 text-sm font-bold text-[#5c2394]">Go back</button>
          <button type="button" onClick={apply} disabled={!dueDate} className="inline-flex min-h-12 flex-[1.4] items-center justify-center gap-2 rounded-full bg-gradient-to-r from-emerald-600 to-green-500 px-4 text-sm font-black text-white shadow-sm disabled:cursor-not-allowed disabled:opacity-45"><Check size={17} strokeWidth={3} /> Get {formatZAR(amountCents, { decimals: false })}</button>
        </div>
      </div>
    </Modal>
  </>;
}
