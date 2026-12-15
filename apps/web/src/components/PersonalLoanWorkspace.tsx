'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ArrowRight, Banknote, ChevronRight, Plus } from 'lucide-react';
import { formatZAR, LOAN_REQUEST_TABS, type LoanRequestTab } from '@xtra/shared';
import { Alert, Button, Loading, PersonalSettlementView, StatusBadge, useApi, useLaunchStatus } from '@xtra/ui';
import { SimpleLoanRequest } from './SimpleLoanRequest';

type View = 'LIST' | 'CREATE' | 'APPLICATION';
const progress: Record<string, number> = { SUBMITTED: 15, REFERRED: 25, UNDER_REVIEW: 50, ACTION_REQUIRED: 50, OFFERS_AVAILABLE: 65, OFFERED: 75, ACCEPTED: 90, FUNDING_PENDING: 90, DISBURSED: 100 };

export function PersonalLoanWorkspace({ title = 'Loans' }: { title?: string }) {
  const router = useRouter();
  const launch = useLaunchStatus();
  const intakeClosed = launch?.personalLoans === 'OFF' || launch?.personalLoans === 'MAINTENANCE';
  const intakeMessage = launch?.personalLoans === 'MAINTENANCE'
    ? 'New loan applications are temporarily unavailable. Try again later.'
    : 'New loan applications are currently unavailable.';
  const [loanTab, setLoanTab] = useState<LoanRequestTab>('recent');
  const [page, setPage] = useState(0);
  const applications = useApi(async c => ({ ...await c.consumer.personalApplicationPage(loanTab, page), tab: loanTab, page }), [loanTab, page]);
  useEffect(() => {
    const refresh = () => { if (!document.hidden && navigator.onLine) void applications.reload(); };
    const timer = window.setInterval(refresh,15000);
    window.addEventListener('focus',refresh);
    return () => { window.clearInterval(timer); window.removeEventListener('focus',refresh); };
  }, [applications.reload]);

  const [view, setView] = useState<View>('LIST'), [active, setActive] = useState<string | null>(null);
  const [requestedAmount, setRequestedAmount] = useState(500000);
  const [requestedRepaymentDays, setRequestedRepaymentDays] = useState<1 | 7 | 30 | undefined>();
  const [returnTo, setReturnTo] = useState<string | null>(null);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('returnTo') === '/app/pay-bills') setReturnTo('/app/pay-bills');
    if (params.get('start') !== 'apply') return;
    const amount = Number(params.get('amountCents'));
    const days = Number(params.get('repaymentDays'));
    if (Number.isInteger(amount) && amount >= 10000 && amount <= 10000000) setRequestedAmount(amount);
    if (days === 1 || days === 7 || days === 30) setRequestedRepaymentDays(days);
    setView('CREATE');
  }, []);
  const close = () => { setView('LIST'); setActive(null); applications.reload(); };
  const submitted = () => { if (returnTo) router.push(returnTo); else close(); };
  const back = () => <button type="button" onClick={close} className="inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-[#5c2394]"><ArrowLeft className="h-4 w-4" /> Back to loans</button>;
  const currentPage = applications.data?.tab === loanTab && applications.data?.page === page ? applications.data : undefined;
  const rows = currentPage?.items ?? [];
  const selectedTab = LOAN_REQUEST_TABS.find(tab => tab.id === loanTab)!;
  if (view === 'CREATE' && intakeClosed) return <section className="space-y-4">{back()}<Alert tone="amber">{intakeMessage}</Alert></section>;
  if (view === 'CREATE') return <section className="mx-auto w-full max-w-xl space-y-4">{back()}<div className="relative overflow-hidden rounded-[26px] bg-gradient-to-br from-[#1b1030] via-[#7100ad] to-[#d91f63] px-5 py-6 text-white shadow-[0_12px_30px_rgba(51,17,78,.25)]"><div className="absolute -bottom-16 -right-10 h-40 w-40 rounded-full bg-[#fb9320] blur-2xl"/><p className="relative text-xs font-semibold uppercase tracking-wider text-white/75">XTRA-CASH · Loans</p><h1 className="relative mt-1 text-2xl font-black text-white">Get a loan</h1><p className="relative mt-1 text-sm text-white/85">Choose an amount. We’ll guide you from there.</p></div><SimpleLoanRequest key={`${requestedAmount}-${requestedRepaymentDays ?? 'term'}`} onSubmitted={submitted} initialAmountCents={requestedAmount} initialRepaymentDays={requestedRepaymentDays} /></section>;
  if (view === 'APPLICATION' && active) return <section className="mx-auto w-full max-w-xl space-y-4">{back()}<PersonalSettlementView key={active} applicationId={active} /></section>;
  return <section className="mx-auto w-full max-w-xl space-y-3 pb-6">
    <header className="flex items-center justify-between gap-3 px-1">
      <div className="min-w-0"><h1 className="text-xl font-black text-[#1b1030]">{title}</h1><p className="text-xs text-muted">Your requests and offers</p></div>
      {intakeClosed ? <span className="rounded-full bg-amber-100 px-3 py-2 text-xs font-bold text-amber-900">Paused</span> : <button type="button" onClick={() => setView('CREATE')} className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full bg-gradient-to-r from-[#8c00cf] to-[#d91f63] px-4 text-sm font-extrabold text-white shadow-sm"><Plus size={16} /> Get XTRA Cash</button>}
    </header>
    {intakeClosed && <Alert tone="amber">{intakeMessage}</Alert>}
    {applications.error && <Alert tone="red">{applications.error}<Button variant="secondary" onClick={applications.reload}>Try again</Button></Alert>}
    {applications.loading && !currentPage ? <Loading /> : !applications.error && !!currentPage && loanTab === 'recent' && !rows.length ? <div className="rounded-2xl border border-[#e8d9f3] bg-white px-4 py-8 text-center shadow-sm"><span className="mx-auto grid h-10 w-10 place-items-center rounded-full bg-[#f3e7f8] text-[#8c00cf]"><Banknote className="h-5 w-5" /></span><h2 className="mt-3 font-bold text-[#1b1030]">No loans yet</h2>{!intakeClosed && <Button className="mt-4 bg-gradient-to-r from-[#8c00cf] to-[#d91f63] text-white" onClick={() => setView('CREATE')}>Get your first loan</Button>}</div> : <><div role="tablist" aria-label="Loans by status" className="flex gap-1 overflow-x-auto rounded-full bg-[#f4eafa] p-1 [scrollbar-width:none]">{LOAN_REQUEST_TABS.map(tab => <button key={tab.id} type="button" role="tab" aria-selected={loanTab === tab.id} onClick={() => { setPage(0); setLoanTab(tab.id); }} className={`flex shrink-0 items-center gap-1 rounded-full px-3 py-2 text-xs font-bold transition ${loanTab === tab.id ? 'bg-white text-[#7100ad] shadow-sm' : 'text-[#685b73]'}`}><span>{tab.label}</span></button>)}</div>{rows.length ? <div className="divide-y divide-[#eee4f3] overflow-hidden rounded-2xl border border-[#e8d9f3] bg-white">{rows.map(app => <button type="button" key={app.id} onClick={() => { setActive(app.id); setView('APPLICATION'); }} className="w-full px-3 py-2.5 text-left transition hover:bg-[#fcf8ff]"><span className="flex min-w-0 items-center gap-2"><strong className="shrink-0 text-sm text-[#1b1030]">{formatZAR(app.amountCents, { decimals: false })}</strong><StatusBadge status={app.status} /><span className="min-w-0 flex-1 truncate text-xs text-muted">{new Date(app.createdAt).toLocaleDateString('en-ZA')}</span><ChevronRight className="h-4 w-4 shrink-0 text-[#8c00cf]" /></span><span className="mt-1.5 block h-0.5 overflow-hidden rounded-full bg-[#eee3f4]"><span className="block h-full rounded-full bg-gradient-to-r from-[#8c00cf] to-[#d91f63]" style={{ width: `${progress[app.status] || 5}%` }} /></span></button>)}</div> : <div className="rounded-xl border border-dashed border-[#ddcce9] bg-white/80 px-3 py-5 text-center text-xs text-muted">No {selectedTab.label.toLowerCase()} loans.</div>}{loanTab !== 'recent' && (page > 0 || currentPage?.hasNextPage) && <div className="flex items-center justify-between gap-2"><Button variant="secondary" disabled={page === 0} onClick={() => setPage(p => p - 1)}>Previous</Button><span className="text-xs text-muted">Page {page + 1}</span><Button variant="secondary" disabled={!currentPage?.hasNextPage} onClick={() => setPage(p => p + 1)}>Next</Button></div>}</>}
  </section>;
}
