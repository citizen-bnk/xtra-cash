'use client';
import { useState } from 'react';
import { formatZAR } from '@xtra/shared';
import { Alert, Button, Card, Field, Input, Loading, PageHeader, Stat, Table, useApi } from '@xtra/ui';
type Report = { revenueCents: number; trialBalanceCents: number; balanced: boolean; entries: { id: string; amountCents: number; type: string; reference: string; memo: string | null; createdAt: string }[] };
function RevenueReport() {
  const report = useApi(c => c.request<Report>('GET', '/admin/reports/revenue'));
  if (report.error) return <Alert tone="red">{report.error}</Alert>;
  if (!report.data) return <Loading />;
  const r = report.data;
  return <div className="space-y-6"><PageHeader title="Platform revenue & ledger" subtitle="All-time revenue balance and the latest 100 revenue ledger entries." /><div className="grid gap-3 sm:grid-cols-2"><Stat href="#revenue-entries" label="Platform revenue" value={formatZAR(r.revenueCents)} sub="Repayment share + accreditation fees" /><Stat href="#revenue-entries" label="Ledger trial balance" value={formatZAR(r.trialBalanceCents)} sub={r.balanced ? 'Balanced' : 'Requires reconciliation'} /></div>{!r.balanced && <Alert tone="red">The trial balance is not zero. Reconcile the ledger before processing financial activity.</Alert>}<h2 id="revenue-entries" className="scroll-mt-6 font-bold">Revenue entries</h2><Table rows={r.entries} empty="No platform revenue recorded yet" columns={[{ header: 'Date', cell: e => new Date(e.createdAt).toLocaleString('en-ZA') }, { header: 'Type', cell: e => e.type.replace(/_/g, ' ') }, { header: 'Reference', cell: e => <code className="text-xs">{e.reference}</code> }, { header: 'Memo', cell: e => e.memo ?? '—' }, { header: 'Revenue', align: 'right', cell: e => formatZAR(e.amountCents) }]} /></div>;
}

type AccountLine = { category: string; account: string; journalType: string; openingCents: number; debitCents: number; creditCents: number; closingCents: number };
type AccountsReport = { from: string; through: string; currency: string; recordedRevenueCents: number; recordedExpensesCents: number; trialBalanceCents: number; lines: AccountLine[] };

function downloadReport(report: AccountsReport) {
  const csvText = (value: string) => '"' + (/^[\s]*[=+@-]/.test(value) ? "'" : '') + value.replaceAll('"', '""') + '"';
  const rows = report.lines.map(line => [
    report.from, report.through, report.currency, csvText(line.category), csvText(line.account), csvText(line.journalType),
    (line.openingCents / 100).toFixed(2), (line.debitCents / 100).toFixed(2),
    (line.creditCents / 100).toFixed(2), (line.closingCents / 100).toFixed(2),
  ].join(','));
  const url = URL.createObjectURL(new Blob([
    'From,Through,Currency,Category,Account,Journal type,Opening,Debits,Credits,Closing\r\n',
    rows.join('\r\n'),
  ], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'xtra-cash-management-accounts-' + report.from + '-' + report.through + '.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function ReportsPage() {
  const [{ from, through }, setPeriod] = useState(() => {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Johannesburg' }).format(new Date());
    return { from: today.slice(0, 7) + '-01', through: today };
  });
  const report = useApi(c => c.request<AccountsReport>('GET', '/admin/reports/management-accounts', undefined, { from, through }), [from, through]);
  const data = report.data;
  const current = data && data.from === from && data.through === through;
  return <div className="space-y-6">
    <PageHeader title="Management accounts" subtitle="XTRA-CASH ledger activity in ZAR. Includes transactions recorded in the platform ledger." />
    <Card>
      <form className="flex flex-wrap items-end gap-3" onSubmit={event => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        setPeriod({ from: String(form.get('from')), through: String(form.get('through')) });
      }}>
        <Field label="From (SAST)"><Input name="from" type="date" required defaultValue={from} /></Field>
        <Field label="Through (SAST)"><Input name="through" type="date" required defaultValue={through} /></Field>
        <Button type="submit" loading={report.loading}>Run report</Button>
        {current && !report.error && <Button type="button" variant="secondary" onClick={() => downloadReport(data)}>Download CSV</Button>}
      </form>
    </Card>
    {report.error && <Alert tone="red">{report.error}</Alert>}
    {report.loading && !current && <Loading />}
    {current && !report.error && <>
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Recorded revenue" value={formatZAR(data.recordedRevenueCents)} />
        <Stat label="Recorded expenses" value={formatZAR(data.recordedExpensesCents)} />
        <Stat label="Closing trial balance" value={formatZAR(data.trialBalanceCents)} />
      </div>
      <Table rows={data.lines} empty="No ledger activity through this date" columns={[
        { header: 'Account', cell: line => line.category + ' / ' + line.account.replaceAll('_', ' ') },
        { header: 'Stream', cell: line => line.journalType.replaceAll('_', ' ') || '—' },
        { header: 'Opening', align: 'right', cell: line => formatZAR(line.openingCents) },
        { header: 'Debits', align: 'right', cell: line => formatZAR(line.debitCents) },
        { header: 'Credits', align: 'right', cell: line => formatZAR(line.creditCents) },
        { header: 'Closing', align: 'right', cell: line => formatZAR(line.closingCents) },
      ]} />
    </>}
    <details className="space-y-3"><summary className="cursor-pointer font-semibold">Recent revenue entries</summary><RevenueReport /></details>
  </div>;
}