'use client';
import { useState } from 'react';
import { Activity, BarChart3, Clock3, Eye, Users } from 'lucide-react';
import { Alert, Card, Loading, PageHeader, Stat, useApi } from '@xtra/ui';

type Usage = {
  days: number; generatedAt: string;
  summary: { screenViews: number; apiActions: number; uniqueUsers: number; failedActions: number; failureRate: number; averageResponseMs: number; p95ResponseMs: number };
  daily: { date: string; views: number; activeUsers: number }[];
  screens: { screen: string; views: number; users: number }[];
  actions: { operation: string; calls: number; failures: number; averageResponseMs: number }[];
  roles: { role: string; views: number; users: number }[];
  applicationsByCurrentStatus: { status: string; applications: number }[];
  scope: string;
};

export default function AnalyticsPage() {
  const [days, setDays] = useState(30);
  const report = useApi(c => c.request<Usage>('GET', '/analytics/platform', undefined, { days }), [days]);
  if (report.error) return <Alert tone="red" title="Usage report unavailable">{report.error}</Alert>;
  if (!report.data) return <Loading />;
  const r = report.data;
  return <div className="space-y-5">
    <PageHeader title="Platform usability" subtitle="How customers, partners and staff use XTRA-CASH." actions={<select aria-label="Reporting period" className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold" value={days} onChange={e => setDays(Number(e.target.value))}><option value={7}>7 days</option><option value={30}>30 days</option><option value={90}>90 days</option></select>} />
    <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      <Stat label="Active users" value={r.summary.uniqueUsers.toLocaleString('en-ZA')} sub={`in ${r.days} days`} icon={<Users className="h-4 w-4"/>}/>
      <Stat label="Screen views" value={r.summary.screenViews.toLocaleString('en-ZA')} icon={<Eye className="h-4 w-4"/>}/>
      <Stat label="Platform actions" value={r.summary.apiActions.toLocaleString('en-ZA')} sub={`${(r.summary.failureRate * 100).toFixed(1)}% failed`} icon={<Activity className="h-4 w-4"/>}/>
      <Stat label="API response time" value={`${r.summary.averageResponseMs} ms`} sub={`95th percentile ${r.summary.p95ResponseMs} ms`} icon={<Clock3 className="h-4 w-4"/>}/>
    </div>
    <div className="grid gap-4 xl:grid-cols-2">
      <Card className="min-w-0"><div className="mb-3 flex items-center gap-2"><BarChart3 className="h-5 w-5 text-[#8b16c2]"/><h2 className="font-extrabold">Daily screen views</h2></div><DailyChart days={r.daily}/><p className="mt-2 text-right text-xs text-slate-500">Unique active users shown below each day</p></Card>
      <Card><h2 className="mb-3 font-extrabold">Most used screens</h2><Rows rows={r.screens.map(x => ({ label: x.screen.replaceAll('.', ' · '), value: x.views.toLocaleString('en-ZA'), hint: `${x.users} users` }))} empty="Screen use will appear as signed-in people navigate the app." /></Card>
      <Card><h2 className="mb-3 font-extrabold">Most used actions</h2><Rows rows={r.actions.map(x => ({ label: x.operation.replaceAll('.', ' · '), value: x.calls.toLocaleString('en-ZA'), hint: `${x.failures} failed · ${Math.round(x.averageResponseMs)} ms avg` }))} empty="No authenticated actions in this period." /></Card>
      <Card><h2 className="mb-3 font-extrabold">Usage by role</h2><Rows rows={r.roles.map(x => ({ label: x.role.replaceAll('_', ' '), value: x.views.toLocaleString('en-ZA'), hint: `${x.users} users` }))} empty="Role activity will appear after users sign in." /></Card>
      <Card><h2 className="mb-3 font-extrabold">Loan application pipeline</h2><Rows rows={r.applicationsByCurrentStatus.map(x => ({ label: x.status.replaceAll('_', ' '), value: x.applications.toLocaleString('en-ZA'), hint: 'applications created in period' }))} empty="No loan applications in this period." /></Card>
    </div>
    <p className="text-xs text-slate-500">{r.scope} Updated {new Date(r.generatedAt).toLocaleString('en-ZA', { timeZone: 'Africa/Johannesburg' })}.</p>
  </div>;
}

function Rows({ rows, empty }: { rows: { label: string; value: string; hint: string }[]; empty: string }) {
  if (!rows.length) return <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-500">{empty}</p>;
  return <div className="divide-y divide-slate-100">{rows.map(row => <div key={row.label} className="flex min-w-0 items-center gap-3 py-2.5"><span className="min-w-0 flex-1 truncate text-sm font-semibold">{row.label}</span><span className="text-right"><b className="block text-sm tabular-nums">{row.value}</b><small className="text-[10px] text-slate-500">{row.hint}</small></span></div>)}</div>;
}

function DailyChart({ days }: { days: Usage['daily'] }) {
  const max = Math.max(1, ...days.map(d => d.views));
  if (!days.length) return <div className="grid h-44 place-items-center rounded-xl bg-slate-50 text-sm text-slate-500">No screen views recorded yet</div>;
  return <div className="flex h-44 items-end gap-1 overflow-x-auto border-b border-l border-slate-200 px-2 pb-1 pt-3">{days.map(day => <div key={day.date} title={`${day.date}: ${day.views} views · ${day.activeUsers} users`} className="flex h-full min-w-5 flex-1 flex-col items-center justify-end gap-1"><div className="w-full max-w-8 rounded-t bg-gradient-to-t from-[#5c2394] to-[#a617d3]" style={{height:`${Math.max(3, day.views / max * 100)}%`}}/><span className="text-[9px] text-slate-500">{new Date(`${day.date}T12:00:00`).toLocaleDateString('en-ZA',{day:'2-digit'})}</span><span className="text-[9px] font-semibold text-slate-400">{day.activeUsers}</span></div>)}</div>;
}

