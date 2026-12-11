'use client';
import Image from 'next/image';
import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Banknote, ChevronRight, FileText, Sparkles } from 'lucide-react';
import { formatZAR } from '@xtra/shared';
import { Alert, Button, Loading, PersonalSettlementView, StatusBadge, useApi, useAuth, useLaunchStatus } from '@xtra/ui';
import { SimpleLoanRequest } from './SimpleLoanRequest';
import { ApplicantDataVault } from './ApplicantDataVault';

type View = 'LIST' | 'CREATE' | 'VAULT' | 'APPLICATION';
const progress: Record<string, number> = { SUBMITTED: 15, REFERRED: 25, UNDER_REVIEW: 50, ACTION_REQUIRED: 50, OFFERS_AVAILABLE: 65, OFFERED: 75, ACCEPTED: 90, FUNDING_PENDING: 90, DISBURSED: 100 };
const actionLabel: Record<string, string> = { ACTION_REQUIRED: 'Respond', OFFERS_AVAILABLE: 'Compare offers', OFFERED: 'Review offer', ACCEPTED: 'Payment', FUNDING_PENDING: 'Payment', DISBURSED: 'Repayments' };

export function PersonalLoanWorkspace({ title = 'Loans' }: { title?: string }) {
  const { me } = useAuth();
  const launch = useLaunchStatus();
  const intakeClosed = launch?.personalLoans === 'OFF' || launch?.personalLoans === 'MAINTENANCE';
  const intakeMessage = launch?.personalLoans === 'MAINTENANCE'
    ? 'New loan applications are temporarily unavailable. Try again later.'
    : 'New loan applications are currently unavailable.';
  const applications = useApi(c => c.consumer.personalApplications());
  const vault = useApi(c => c.consumer.applicantVault());
  useEffect(() => {
    const refresh = () => { if (!document.hidden && navigator.onLine) void applications.reload(); };
    const timer = window.setInterval(refresh,15000);
    window.addEventListener('focus',refresh);
    return () => { window.clearInterval(timer); window.removeEventListener('focus',refresh); };
  }, [applications.reload]);

  const [view, setView] = useState<View>('LIST'), [active, setActive] = useState<string | null>(null), [loanTab, setLoanTab] = useState<'recent' | 'accepted' | 'active' | 'rejected' | 'all'>('recent');
  const [requestedAmount, setRequestedAmount] = useState(500000);
  const [requestedRepaymentDays, setRequestedRepaymentDays] = useState<1 | 7 | 30 | undefined>();
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('start') !== 'apply') return;
    const amount = Number(params.get('amountCents'));
    const days = Number(params.get('repaymentDays'));
    if (Number.isInteger(amount) && amount >= 10000 && amount <= 10000000) setRequestedAmount(amount);
    if (days === 1 || days === 7 || days === 30) setRequestedRepaymentDays(days);
    setView('CREATE');
  }, []);
  const close = () => { setView('LIST'); setActive(null); applications.reload(); vault.reload(); };
  const back = () => <button type="button" onClick={close} className="inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-[#5c2394]"><ArrowLeft className="h-4 w-4" /> Back to loans</button>;
  const allApplications = applications.data ?? [];
  const now = Date.now();
  const tabItems = [
    { id: 'recent' as const, label: 'Recent', rows: allApplications.slice(0, 10) },
    { id: 'accepted' as const, label: 'Accepted', rows: allApplications.filter(app => ['ACCEPTED', 'FUNDING_PENDING', 'FUNDING_FAILED'].includes(app.status)) },
    { id: 'active' as const, label: 'Active', rows: allApplications.filter(app => app.status === 'DISBURSED') },
    { id: 'rejected' as const, label: 'Rejected', rows: allApplications.filter(app => app.status === 'DECLINED') },
    { id: 'all' as const, label: 'All', rows: allApplications },
  ];
  const selectedTab = tabItems.find(tab => tab.id === loanTab) ?? tabItems[0];
  if (view === 'CREATE' && intakeClosed) return <section className="space-y-4">{back()}<Alert tone="amber">{intakeMessage}</Alert></section>;
  if (view === 'CREATE') return <section className="mx-auto w-full max-w-xl space-y-4">{back()}<div className="relative overflow-hidden rounded-[26px] bg-gradient-to-br from-[#1b1030] via-[#7100ad] to-[#d91f63] px-5 py-6 text-white shadow-[0_12px_30px_rgba(51,17,78,.25)]"><div className="absolute -bottom-16 -right-10 h-40 w-40 rounded-full bg-[#fb9320] blur-2xl"/><p className="relative text-xs font-semibold uppercase tracking-wider text-white/75">XTRA-CASH · Loans</p><h1 className="relative mt-1 text-2xl font-black text-white">Get a loan</h1><p className="relative mt-1 text-sm text-white/85">Choose an amount. We’ll guide you from there.</p></div><SimpleLoanRequest key={`${requestedAmount}-${requestedRepaymentDays ?? 'term'}`} onSubmitted={close} initialAmountCents={requestedAmount} initialRepaymentDays={requestedRepaymentDays} /></section>;
  if (view === 'VAULT') return <section className="mx-auto w-full max-w-xl space-y-4">{back()}<ApplicantDataVault onReady={() => { vault.reload(); setView('CREATE'); }} /></section>;
  if (view === 'APPLICATION' && active) return <section className="mx-auto w-full max-w-xl space-y-4">{back()}<PersonalSettlementView key={active} applicationId={active} /></section>;
  return <section className="mx-auto w-full max-w-xl space-y-4 pb-6">
    <div className="relative overflow-hidden rounded-[28px] bg-[radial-gradient(circle_at_100%_0%,#f6008f_0%,transparent_32%),linear-gradient(145deg,#1b1030_0%,#5c2394_55%,#a617d3_100%)] p-5 text-white shadow-[0_14px_32px_rgba(37,0,65,.25)]">
      <div className="absolute -bottom-20 -right-6 h-44 w-44 rounded-full bg-[#fb9320] blur-3xl" />
      <div className="relative"><p className="text-xs font-bold uppercase tracking-[.18em] text-white/75">XTRA-CASH</p><h1 className="mt-2 text-2xl font-black text-white">{title}</h1><p className="mt-1 text-sm text-white/85">Hi {me?.firstName || 'there'} 👋 What would you like to do?</p></div>
      {intakeClosed ? <p className="relative mt-5 rounded-xl bg-white/15 p-3 text-sm text-white">{intakeMessage}</p> : <button type="button" onClick={() => setView('CREATE')} className="relative mt-5 flex w-full items-center gap-3 rounded-[22px] border border-white/80 bg-white/95 p-4 text-left text-[#1b1030] shadow-[0_6px_22px_rgba(27,16,48,.22)]"><span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-[#fb9320] to-[#d91f63] text-white"><Banknote className="h-6 w-6" /></span><span className="min-w-0 flex-1"><strong className="block text-base font-black">Get a Loan</strong><span className="block text-xs text-[#5c2394]">Quick, simple and flexible</span></span><ArrowRight className="h-5 w-5 text-[#5c2394]" /></button>}
      <div className="relative mt-4 flex items-end justify-between"><p className="max-w-[48%] text-xs leading-relaxed text-white/85">Choose an amount and see offers from accredited lenders.</p><Image src="/brand/photo/customer-loan.png" alt="" aria-hidden width={150} height={105} className="-mb-5 h-24 w-36 object-contain object-bottom" /></div>
    </div>
    {!intakeClosed && vault.data && !vault.data.eligible && <button type="button" onClick={() => setView('VAULT')} className="flex w-full items-center gap-3 rounded-2xl border border-[#e4d5ef] bg-white p-3 text-left shadow-sm"><span className="grid h-10 w-10 place-items-center rounded-xl bg-[#f3e7f8] text-[#8c00cf]"><FileText className="h-5 w-5" /></span><span className="min-w-0 flex-1"><b className="block text-sm">Add your bank statements</b><span className="block text-xs text-muted">Get your profile ready for a loan</span></span><ChevronRight className="h-4 w-4 text-[#8c00cf]" /></button>}
    <div className="flex items-center justify-between px-1 pt-2"><div><h2 className="text-lg font-black text-[#1b1030]">My loan requests</h2><p className="text-xs text-muted">Offers, progress and repayments</p></div><span className="grid h-9 w-9 place-items-center rounded-full bg-[#f2e4fa] text-[#8c00cf]"><Sparkles className="h-4 w-4" /></span></div>
    {applications.error && <Alert tone="red">{applications.error}<Button variant="secondary" onClick={applications.reload}>Try again</Button></Alert>}
    {applications.loading && !applications.data ? <Loading /> : !applications.error && !applications.data?.length ? <div className="rounded-[22px] border border-[#e8d9f3] bg-white p-6 text-center shadow-sm"><span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-[#f3e7f8] text-[#8c00cf]"><Banknote className="h-6 w-6" /></span><h3 className="mt-3 font-bold">No loan requests yet</h3>{!intakeClosed && <><p className="mt-1 text-sm text-muted">Your loan journey starts with an amount and repayment period.</p><Button className="mt-4 bg-gradient-to-r from-[#8c00cf] to-[#d91f63] text-white" onClick={() => setView('CREATE')}>Get your first loan</Button></>}</div> : <><div role="tablist" aria-label="Loan requests by status" className="flex gap-1.5 overflow-x-auto rounded-2xl bg-[#f4eafa] p-1 [scrollbar-width:none]">{tabItems.map(tab => <button key={tab.id} type="button" role="tab" aria-selected={loanTab === tab.id} onClick={() => setLoanTab(tab.id)} className={`flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition ${loanTab === tab.id ? 'bg-white text-[#7100ad] shadow-sm' : 'text-[#685b73]'}`}><span>{tab.label}</span><span className={`rounded-full px-1.5 py-0.5 text-[10px] ${loanTab === tab.id ? 'bg-[#f1e3fa] text-[#7100ad]' : 'bg-white/70 text-[#766b80]'}`}>{tab.rows.length}</span></button>)}</div>{selectedTab.rows.length ? <div className="space-y-2">{selectedTab.rows.map(app => <button type="button" key={app.id} onClick={() => { setActive(app.id); setView('APPLICATION'); }} className="w-full rounded-2xl border border-[#e8d9f3] bg-white p-3.5 text-left shadow-sm"><span className="flex items-center justify-between gap-2"><strong className="text-base text-[#1b1030]">{formatZAR(app.amountCents)}</strong><StatusBadge status={app.status} /></span><span className="mt-1 flex justify-between gap-2 text-xs text-muted"><span>{app.repaymentDays ? `Due ${app.repaymentDays} days after funding` : `${app.termMonths} months`} · {new Date(app.createdAt).toLocaleDateString('en-ZA')}</span><span className="font-semibold text-[#8c00cf]">{actionLabel[app.status] || 'View'} →</span></span><span className="mt-2.5 block h-1 overflow-hidden rounded-full bg-[#eee3f4]"><span className="block h-full rounded-full bg-gradient-to-r from-[#8c00cf] to-[#d91f63]" style={{ width: `${progress[app.status] || 5}%` }} /></span></button>)}</div> : <div className="rounded-2xl border border-dashed border-[#ddcce9] bg-white/80 px-4 py-6 text-center text-sm text-muted">No {selectedTab.label.toLowerCase()} loan requests.</div>}</>}
  </section>;
}
