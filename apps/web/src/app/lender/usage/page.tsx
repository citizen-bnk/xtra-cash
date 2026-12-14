'use client';
import { useState } from 'react';
import { Activity, BarChart3, FileStack } from 'lucide-react';
import { Alert, Card, Loading, PageHeader, Stat, useApi } from '@xtra/ui';

type Usage = { days: number; generatedAt: string; summary: { screenViews: number; actions: number; failedActions: number; failureRate: number }; daily: { date: string; views: number }[]; screens: { screen: string; views: number }[]; applicationsByCurrentStatus: { status: string; count: number }[]; loansByStatus: { status: string; count: number }[]; scope: string };

export default function LenderUsagePage() {
  const [days, setDays] = useState(30);
  const usage = useApi(c => c.request<Usage>('GET', '/analytics/lender', undefined, { days }), [days]);
  if (usage.error) return <Alert tone="red" title="Insights unavailable">{usage.error}</Alert>;
  if (!usage.data) return <Loading />;
  const r = usage.data, max = Math.max(1, ...r.daily.map(x => x.views));
  return <div className="space-y-5">
    <PageHeader title="Performance insights" subtitle="Your application flow and lender workspace activity." actions={<select aria-label="Reporting period" className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold" value={days} onChange={e => setDays(Number(e.target.value))}><option value={7}>7 days</option><option value={30}>30 days</option><option value={90}>90 days</option></select>} />
    <div className="grid grid-cols-2 gap-3 xl:grid-cols-4"><Stat label="Your screen views" value={r.summary.screenViews.toLocaleString('en-ZA')} icon={<BarChart3 className="h-4 w-4"/>}/><Stat label="Your actions" value={r.summary.actions.toLocaleString('en-ZA')} icon={<Activity className="h-4 w-4"/>}/><Stat label="Applications assigned" value={r.applicationsByCurrentStatus.reduce((sum, x) => sum + x.count, 0).toLocaleString('en-ZA')} icon={<FileStack className="h-4 w-4"/>}/><Stat label="Loans in portfolio" value={r.loansByStatus.reduce((sum, x) => sum + x.count, 0).toLocaleString('en-ZA')} /></div>
    <div className="grid gap-4 xl:grid-cols-2"><Card><h2 className="mb-3 font-extrabold">Workspace use by day</h2>{r.daily.length ? <div className="flex h-44 items-end gap-1 overflow-x-auto border-b border-l border-slate-200 px-2 pb-1 pt-3">{r.daily.map(day => <div key={day.date} title={`${day.date}: ${day.views} views`} className="flex h-full min-w-5 flex-1 flex-col items-center justify-end gap-1"><div className="w-full max-w-8 rounded-t bg-gradient-to-t from-[#5c2394] to-[#a617d3]" style={{height:`${Math.max(3, day.views / max * 100)}%`}}/><span className="text-[9px] text-slate-500">{new Date(`${day.date}T12:00:00`).toLocaleDateString('en-ZA',{day:'2-digit'})}</span></div>)}</div> : <Empty text="Workspace activity will appear here as your team uses the lender portal."/>}</Card><Card><h2 className="mb-3 font-extrabold">Most used sections</h2><Rows rows={r.screens.map(x => ({ name: x.screen.replaceAll('.', ' · '), count: x.views }))} empty="No screen activity in this period."/></Card><Card><h2 className="mb-3 font-extrabold">Applications by current status</h2><Rows rows={r.applicationsByCurrentStatus.map(x => ({ name: x.status.replaceAll('_', ' '), count: x.count }))} empty="No applications assigned in this period."/></Card><Card><h2 className="mb-3 font-extrabold">Loans by status</h2><Rows rows={r.loansByStatus.map(x => ({ name: x.status.replaceAll('_', ' '), count: x.count }))} empty="Your loan book has no records yet."/></Card></div>
    <p className="text-xs text-slate-500">{r.scope} Updated {new Date(r.generatedAt).toLocaleString('en-ZA', { timeZone: 'Africa/Johannesburg' })}.</p>
  </div>;
}

function Rows({ rows, empty }: { rows: { name: string; count: number }[]; empty: string }) { return rows.length ? <div className="divide-y divide-line">{rows.map(row => <div key={row.name} className="flex justify-between gap-3 py-2.5 text-sm"><span className="truncate font-semibold">{row.name}</span><b className="tabular-nums">{row.count}</b></div>)}</div> : <Empty text={empty}/>; }
function Empty({ text }: { text: string }) { return <p className="rounded-xl bg-brand-soft p-4 text-sm text-muted">{text}</p>; }

