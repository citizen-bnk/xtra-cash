'use client';
import Image from 'next/image';
import Link from 'next/link';
import { Activity, AlertTriangle, Banknote, CheckCircle2, FileStack, ShieldCheck, Users } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { formatZAR } from '@xtra/shared';
import { Alert, Card, Loading, useApi, WorkspaceDashboard } from '@xtra/ui';

export default function Dashboard() {
  const stats = useApi((client) => client.admin.stats());
  const audit = useApi((client) => client.admin.audit(1));
  const data = stats.data;

  const cards = data ? [
    { title: 'Customers', value: data.users.consumers, icon: Users, href: '/users?role=CONSUMER', tone: 'purple' },
    { title: 'Loan applications', value: data.personalApplications ?? 0, icon: FileStack, href: '/applications', tone: 'purple' },
    { title: 'Active loans', value: data.loans.active, icon: Banknote, href: '/loans', tone: 'orange' },
    { title: 'Transactions · 30 days', value: data.transactions.last30DaysCount, icon: Activity, href: '/transactions', tone: 'purple' },
    { title: 'Items awaiting review', value: data.kycPending + data.lendersPendingReview + data.fundingPending + data.payoutsPending, icon: ShieldCheck, href: '/kyc', tone: 'green' },
  ].filter((item) => item.value > 0) : [];

  const queues = data ? [
    { label: 'Identity reviews', count: data.kycPending, href: '/kyc' },
    { label: 'Lender applications', count: data.lendersPendingReview, href: '/lenders?status=UNDER_REVIEW' },
    { label: 'Lender funding', count: data.fundingPending, href: '/funding' },
    { label: 'Payout requests', count: data.payoutsPending, href: '/affiliates' },
    { label: 'Commissions', count: data.commissionsPending, href: '/affiliates' },
  ].filter((item) => item.count > 0) : [];

  const hasLoans = !!data && (data.loans.active > 0 || data.loans.inArrears > 0 || data.loans.outstandingCents > 0 || data.loans.advancedCents > 0);
  const volumeDays = (data?.dailyVolume ?? []).filter((day) => day.walletCents + day.creditCents > 0);
  const maxVolume = Math.max(1, ...volumeDays.map((day) => day.walletCents + day.creditCents));

  return <div className="xc-app-theme space-y-3 text-[#1b1030]">
    <div className="relative flex min-h-[140px] flex-wrap items-center justify-between gap-3 overflow-hidden rounded-2xl bg-gradient-to-r from-[#1b1030] via-[#5c2394] to-[#d91f63] px-5 py-4 text-white shadow-sm sm:min-h-[154px] sm:px-7">
      <div aria-hidden className="absolute inset-y-0 right-0 hidden w-[38%] bg-gradient-to-l from-transparent to-[#5c2394]/20 md:block" />
      <Image src="/brand/photo/operations-team.png" alt="" aria-hidden width={980} height={574} priority className="pointer-events-none absolute -bottom-12 right-2 hidden h-[210px] w-[34%] object-contain object-right-bottom opacity-95 md:block" />
      <div className="relative z-10 min-w-0 md:max-w-[60%]"><div className="text-xs font-bold uppercase tracking-[.16em] text-white/70">Operations · Lending · Payments · Compliance</div><h1 className="mt-1 text-2xl font-extrabold text-white sm:text-3xl">XTRA-CASH <span className="font-medium italic">Back Office</span></h1><p className="mt-1 max-w-2xl text-sm text-white/85">Live platform overview</p></div>
      <div className="flex items-center gap-2 rounded-xl border border-white/25 bg-white/10 px-3 py-2 text-sm"><span className="h-2 w-2 rounded-full bg-emerald-300"/>Live records</div>
    </div>

    <WorkspaceDashboard scope="office"/>
    {stats.error && <Alert tone="red">Dashboard data could not be loaded. Refresh to try again.</Alert>}
    {stats.loading && !data ? <Loading /> : data && <>
      {cards.length > 0 && <section aria-label="Live platform summary" className="grid grid-cols-2 gap-2 sm:grid-cols-3 2xl:grid-cols-5">
        {cards.map(({ title, value, icon: Icon, href, tone }) => <Link key={title} href={href} className="rounded-xl border border-[#e6deed] bg-white p-3 shadow-[0_2px_8px_rgba(27,16,48,.07)] transition hover:border-[#a617d3] sm:p-3.5"><div className="flex items-center gap-2"><span className={`grid h-9 w-9 place-items-center rounded-xl ${tone === 'orange' ? 'bg-[#fb9320]' : tone === 'green' ? 'bg-emerald-500' : 'bg-gradient-to-br from-[#a617d3] to-[#5c2394]'} text-white`}><Icon className="h-5 w-5"/></span><span className="text-xs font-semibold leading-tight text-slate-700">{title}</span></div><div className="mt-2 text-xl font-extrabold tabular-nums sm:text-2xl">{value.toLocaleString('en-ZA')}</div></Link>)}
      </section>}

      {(queues.length > 0 || hasLoans || volumeDays.length > 0 || !!audit.data?.items.length) && <section className="grid gap-3 xl:grid-cols-2">
        {queues.length > 0 && <Panel title="Needs attention" icon={AlertTriangle} href="/kyc">{queues.map((item) => <Link key={item.label} href={item.href} className="flex items-center gap-3 border-t border-slate-100 py-3 text-sm first:border-0"><span className="min-w-0 flex-1 font-semibold">{item.label}</span><span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-900">{item.count}</span></Link>)}</Panel>}

        {hasLoans && <Panel title="Loan book" icon={Banknote} href="/loans">
          <Metric label="Active loans" value={data!.loans.active.toLocaleString('en-ZA')} />
          <Metric label="In arrears" value={data!.loans.inArrears.toLocaleString('en-ZA')} />
          {data!.loans.outstandingCents > 0 && <Metric label="Outstanding" value={formatZAR(data!.loans.outstandingCents)} />}
          {data!.loans.advancedCents > 0 && <Metric label="Advanced to date" value={formatZAR(data!.loans.advancedCents)} />}
        </Panel>}

        {volumeDays.length > 0 && <Panel title="Daily transaction volume" icon={Activity} href="/transactions">
          <div className="flex h-36 items-end gap-1.5 border-b border-l border-slate-200 px-2 pb-1 pt-3 sm:gap-2">{volumeDays.map((day) => {
            const total = day.walletCents + day.creditCents;
            return <div key={day.date} title={`${day.date}: ${formatZAR(total)}`} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1"><div className="w-full max-w-10 rounded-t bg-gradient-to-t from-[#5c2394] to-[#a617d3]" style={{height:`${Math.max(5, total / maxVolume * 100)}%`}}/><span className="truncate text-[9px] text-slate-500">{new Date(day.date).toLocaleDateString('en-ZA',{day:'2-digit',month:'short'})}</span></div>;
          })}</div>
          <p className="mt-2 text-right text-xs font-semibold text-slate-600">Last 30 days · {formatZAR(data.transactions.last30DaysVolumeCents)}</p>
        </Panel>}

        {!!audit.data?.items.length && <Panel title="Recent activity" icon={CheckCircle2} href="/audit">
          {audit.data.items.slice(0, 6).map((item) => <div key={item.id} className="flex items-center gap-2 border-t border-slate-100 py-2.5 text-xs first:border-0"><CheckCircle2 className="h-4 w-4 shrink-0 text-[#8b16c2]"/><span className="min-w-0 flex-1 truncate font-semibold">{item.action.replace(/[._]/g, ' ')} · {item.entityType}</span><span className="whitespace-nowrap text-slate-500">{new Date(item.createdAt).toLocaleDateString('en-ZA')}</span></div>)}
        </Panel>}

      </section>}
      {!cards.length && !queues.length && !hasLoans && !volumeDays.length && !audit.data?.items.length && <Card className="border-dashed p-5 text-sm text-slate-600">No live activity to show yet. Dashboard sections will appear as platform records are created.</Card>}
    </>}
  </div>;
}

function Panel({ title, icon: Icon, href, children }: { title: string; icon: LucideIcon; href: string; children: React.ReactNode }) {
  return <section className="min-w-0 rounded-2xl border border-[#e6deed] bg-white p-3 shadow-[0_2px_8px_rgba(27,16,48,.07)] sm:p-4"><div className="mb-2 flex items-center gap-2"><Icon className="h-5 w-5 shrink-0 text-[#a617d3]"/><h2 className="min-w-0 flex-1 truncate text-sm font-extrabold sm:text-base">{title}</h2><Link href={href} className="whitespace-nowrap text-[10px] font-bold text-[#5c2394] sm:text-xs">View <span aria-hidden>→</span></Link></div>{children}</section>;
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div className="flex items-center justify-between gap-3 border-t border-slate-100 py-2.5 text-sm first:border-0"><span className="text-slate-600">{label}</span><b className="tabular-nums">{value}</b></div>;
}
