'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState, type FormEvent, type ReactNode } from 'react';
import { formatZAR } from '@xtra/shared';
import { Alert, Button, Card, Field, Input, Loading, Modal, PageHeader, RecordActions, RecordLine, Select, useApi, useAuth, useClient } from '@xtra/ui';

type Row = { id: string; created_at: string; created_by: string; approved_by: string | null };
type Direction = 'platform' | 'developer';
type Detail = {
  developer: { email: string; organization: string | null; suspended_at: string | null; has_billing: boolean };
  agreements: Array<Row & { kind: string; version: string; counterparty: string; evidence: string; signed_on: string; effective_on: string; ends_on: string | null; retired_at: string | null }>;
  rates: Array<Row & { label: string; basis_points: number; direction: Direction; effective_on: string; ends_on: string }>;
  revenue: Array<Row & { reference: string; evidence: string; rate_id: string; earned_on: string; basis_cents: string; amount_cents: string; direction: Direction; settled_at: string | null; settlement_ref: string | null }>;
  totals: Array<{ direction: Direction; outstanding: string | null; settled: string | null }>;
  cases: Array<Row & { title: string; status: string; assigned_to: string; due_on: string | null; priority: string }>;
  keys: Array<Row & { label: string; mode: string; prefix: string; revoked_at: string | null }>;
  activity: Array<{ id: string; actor: string; kind: string; details: Record<string, unknown>; created_at: string }>;
  usage: Array<{ mode: string; window_start: string; calls: number }>;
  billing: Array<{ provider_id: string; kind: string; updated_at: string; details: { status: string; mode: string; currency?: string; amountPaid?: number; amountDue?: number } }>;
};
type FormField = { key: string; label: string; type?: 'date' | 'number'; optional?: boolean; options?: Array<[string, string]> };
type Command = { action: string; title: string; id?: string; fields?: FormField[]; explanation?: string };
const dates: FormField[] = [
  { key: 'effectiveOn', label: 'Effective date', type: 'date' },
  { key: 'endsOn', label: 'End date', type: 'date' },
];
const reason = [{ key: 'reason', label: 'Reason' }];
const tabs = ['Activity', 'Subscriptions', 'Support', 'Agreements', 'Rates', 'Revenue'] as const;
const label = (value: string) => value.replaceAll('_', ' ');
const day = (value: string) => value.slice(0, 10);
const time = (value: string) => new Date(value).toLocaleString('en-ZA', { timeZone: 'Africa/Johannesburg' });
const money = (value: string | number | null) => formatZAR(Number(value ?? 0));
const flow = (direction: Direction) => direction === 'platform' ? 'Due to XTRA-CASH' : 'Due to developer';

function Section({ title, button, children }: { title: string; button?: ReactNode; children: ReactNode }) {
  return <section className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-bold">{title}</h2>{button}</div>
    <div className="overflow-hidden rounded-2xl border border-line bg-white">{children}</div>
  </section>;
}
function Empty({ children }: { children: ReactNode }) {
  return <p className="p-4 text-sm text-muted">{children}</p>;
}

export default function DeveloperPage() {
  const { id } = useParams<{ id: string }>();
  const { me } = useAuth();
  const superAdmin = !!me?.roles.includes('SUPER_ADMIN');
  const client = useClient();
  const route = '/admin/developers/' + id;
  const detail = useApi(c => c.request<Detail>('GET', route), [route]);
  const [tab, setTab] = useState<(typeof tabs)[number]>('Activity');
  const [command, setCommand] = useState<Command | null>(null);
  const [preview, setPreview] = useState<{ title: string; content: ReactNode } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  function start(value: Command) {
    setError('');
    setMessage('');
    setCommand(value);
  }
  function action(action: string, title: string, id?: string, fields?: FormField[], explanation?: string) {
    return { label: title, onSelect: () => start({ action, title, id, fields, explanation }) };
  }
  function open(title: string, content: ReactNode) {
    return { label: 'View details', onSelect: () => setPreview({ title, content }) };
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!command || busy) return;
    const payload: Record<string, string | number | undefined> = { action: command.action, recordId: command.id };
    const fields = new FormData(event.currentTarget);
    for (const field of command.fields ?? []) {
      const value = String(fields.get(field.key) ?? '').trim();
      if (value) payload[field.key] = field.type === 'number' ? Number(value) : value;
    }
    setBusy(true);
    setError('');
    try {
      const result = await client.request<{ changed?: number }>('POST', route, payload);
      setCommand(null);
      setMessage(result.changed === undefined ? 'Saved and logged.' : `Reconciled ${result.changed} changed billing records.`);
      await detail.reload();
    } catch (exception) {
      setError(exception instanceof Error ? exception.message : 'This change could not be saved.');
    } finally { setBusy(false); }
  }

  if (!detail.data) return detail.error ? <Alert tone="red">{detail.error}</Alert> : <Loading />;
  const d = detail.data;
  const agreements = d.agreements.filter(row => row.kind === 'commercial' && row.approved_by && !row.retired_at);
  const rates = d.rates.filter(row => row.approved_by);
  const button = (v: Command, disabled = false) => <Button size="sm" disabled={disabled} onClick={() => start(v)}>{v.title}</Button>;

  return <div className="space-y-5">
    <Link href="/developers" className="text-sm font-semibold text-brand-purple hover:underline">All developers</Link>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <PageHeader title={d.developer.organization || d.developer.email} subtitle={d.developer.organization ? d.developer.email : 'Developer workspace'} />
      {superAdmin && <RecordActions label="Developer actions" actions={[
        action('organization','Edit organisation',undefined,[{ key: 'organization', label: 'Organisation name' }]),
        d.developer.suspended_at
          ? action('restore','Restore access',undefined,reason)
          : action('suspend','Suspend access',undefined,reason,'This blocks API calls, handoffs and new keys. Developers can still access support and manage existing billing.'),
      ]} />}
    </div>
    {d.developer.suspended_at && <Alert tone="amber">Developer access is suspended.</Alert>}
    {message && <Alert tone="green">{message}</Alert>}
    {detail.error && <Alert tone="red">{detail.error}</Alert>}
    <nav aria-label="Developer workspace sections" className="flex flex-wrap gap-2">
      {tabs.map(value => <Button key={value} size="sm" variant={tab === value ? 'primary' : 'secondary'}
        aria-pressed={tab === value} onClick={() => setTab(value)}>{value}</Button>)}
    </nav>

    {tab === 'Activity' && <>
      <Section title="Daily API usage">
        {d.usage.map(row => <RecordLine key={row.mode + row.window_start} title={day(row.window_start)} status={row.mode} value={row.calls + ' calls'} />)}
        {!d.usage.length && <Empty>No API calls recorded in the last 30 days.</Empty>}
      </Section>
      <Section title="API keys">
        {d.keys.map(row => <RecordLine key={row.id} title={row.label} description={row.prefix + '…'} value={row.mode}
          status={row.revoked_at ? 'Revoked' : 'Active'} actions={superAdmin && !row.revoked_at &&
          <RecordActions actions={[action('revoke_key','Revoke key',row.id,reason)]} />} />)}
        {!d.keys.length && <Empty>No keys created.</Empty>}
      </Section>
      <Section title="Activity log">
        {d.activity.map(row => <RecordLine key={row.id} title={label(row.kind.replaceAll('.', ' · '))} description={row.actor}
          value={time(row.created_at)} actions={<RecordActions actions={[open('Activity details',
            <dl className="space-y-2 break-words text-sm"><div><dt>Actor</dt><dd>{row.actor}</dd></div>
              {Object.entries(row.details).map(([key,value]) => <div key={key}><dt className="font-semibold">{label(key)}</dt><dd>{value != null && (typeof value === 'object' ? JSON.stringify(value) : String(value))}</dd></div>)}
            </dl>)]} />} />)}
        {!d.activity.length && <Empty>No activity logged since tracking began.</Empty>}
      </Section>
    </>}

    {tab === 'Subscriptions' && <Section title="Subscriptions and invoices" button={superAdmin && d.developer.has_billing &&
      button({ action:'sync_billing', title:'Reconcile billing', explanation:'Refresh subscriptions and invoices from the payment provider.' })}>
      {d.billing.map(row => <RecordLine key={row.provider_id} title={row.kind + ' · ' + row.provider_id}
        description={time(row.updated_at) + ' · ' + row.details.mode} status={label(row.details.status ?? 'Unknown')}
        value={row.details.currency === 'zar' ? money(row.details.amountPaid ?? 0) : undefined}
        actions={<RecordActions actions={[open('Billing record', <pre className="whitespace-pre-wrap break-all text-sm">{JSON.stringify(row.details, null, 2)}</pre>)]} />} />)}
      {!d.billing.length && <Empty>{d.developer.has_billing ? 'This billing account has no reconciled records.' : 'No subscription account. This developer can use the sandbox.'}</Empty>}
    </Section>}

    {tab === 'Support' && <Section title="Support cases" button={button({ action:'open_case', title:'Open case', fields:[
      { key:'title', label:'Issue summary' }, { key:'assignedTo', label:'Assigned staff member or team' },
      { key:'priority', label:'Priority', options:[['normal','Normal'],['urgent','Urgent']] },
      { key:'dueOn', label:'Due date', type:'date', optional:true },
    ] })}>
      {d.cases.map(row => <RecordLine key={row.id} title={row.title} description={row.assigned_to}
        status={row.status === 'closed' ? 'Closed' : row.priority === 'urgent' ? 'Urgent' : 'Open'}
        value={row.due_on ? day(row.due_on) : undefined}
        actions={<RecordActions actions={[
          action('case_note','Add case note',row.id,[{ key:'note', label:'Note' }]),
          ...(row.status === 'open' ? [action('assign_case','Assign case',row.id,[
            { key:'assignedTo', label:'Assigned staff member or team' },
            { key:'dueOn', label:'Due date (leave blank to clear)', type:'date', optional:true },
          ])] : []),
          row.status === 'open' ? action('close_case','Close case',row.id,[{ key:'note', label:'Resolution' }])
            : action('reopen_case','Reopen case',row.id,[{ key:'note', label:'Reason' }]),
        ]} />} />)}
      {!d.cases.length && <Empty>No support cases.</Empty>}
    </Section>}

    {tab === 'Agreements' && <Section title="Legal agreements" button={superAdmin && button({ action:'agreement',title:'Record signed agreement',fields:[
      { key:'kind', label:'Agreement type', options:[['commercial','Commercial'],['data_processing','Data processing'],['service_level','Service level']] },
      { key:'version', label:'Version' }, { key:'counterparty', label:'Legal counterparty' },
      { key:'evidence', label:'Signed document reference' }, { key:'signedOn', label:'Signed date', type:'date' },
      dates[0], { ...dates[1], optional:true },
    ] })}>
      {d.agreements.map(row => <RecordLine key={row.id} title={label(row.kind) + ' · ' + row.version}
        description={row.counterparty} value={day(row.effective_on)} status={row.retired_at ? 'Retired' : row.approved_by ? 'Approved' : 'Pending approval'}
        actions={<RecordActions actions={[
          open('Agreement evidence', <p className="break-words text-sm">{row.evidence}<br />Signed {day(row.signed_on)}{row.ends_on && ' · Ends ' + day(row.ends_on)}</p>),
          ...(superAdmin && !row.retired_at ? [
            ...(!row.approved_by && row.created_by !== me?.id ? [action('approve_agreement','Approve agreement',row.id)] : []),
            action('retire_agreement','Retire agreement',row.id,reason),
          ] : []),
        ]} />} />)}
      {!d.agreements.length && <Empty>No signed agreements registered.</Empty>}
    </Section>}

    {tab === 'Rates' && <Section title="Commercial rates" button={superAdmin && button({ action:'rate',title:'Propose rate',fields:[
      { key:'agreementId', label:'Approved commercial agreement', options:agreements.map(row => [row.id,row.version + ' · ' + row.counterparty]) },
      { key:'label', label:'Rate name' }, { key:'direction', label:'Payment direction', options:[['platform',flow('platform')],['developer',flow('developer')]] },
      { key:'basisPoints', label:'Rate in basis points (100 = 1%)', type:'number' }, ...dates,
    ] }, !agreements.length)}>
      {d.rates.map(row => <RecordLine key={row.id} title={row.label} description={flow(row.direction) + ' · ' + day(row.effective_on) + ' to ' + day(row.ends_on)}
        status={row.approved_by ? 'Approved' : 'Pending approval'} value={row.basis_points / 100 + '%'}
        actions={superAdmin && !row.approved_by && row.created_by !== me?.id &&
          <RecordActions actions={[action('approve_rate','Approve rate',row.id)]} />} />)}
      {!d.rates.length && <Empty>Record and approve a commercial agreement before proposing a rate.</Empty>}
    </Section>}

    {tab === 'Revenue' && <>
      <div className="grid gap-3 sm:grid-cols-2">
        {(['platform','developer'] as const).map(direction => {
          const total = d.totals.find(record => record.direction === direction);
          return <Card key={direction}><h2 className="font-semibold">{flow(direction)}</h2>
            <p className="text-xl font-bold">{money(total?.outstanding ?? null)} outstanding</p>
            <p className="text-sm text-muted">{money(total?.settled ?? null)} settled</p>
          </Card>;
        })}
      </div>
      <Section title="Revenue and partner earnings" button={superAdmin && button({ action:'revenue',title:'Record earned amount',fields:[
        { key:'rateId', label:'Approved rate', options:rates.map(row => [row.id,row.label + ' · ' + day(row.effective_on)]) },
        { key:'earnedOn', label:'Earning date', type:'date' }, { key:'basisCents', label:'Qualifying amount in cents (R100 = 10 000)', type:'number' },
        { key:'reference', label:'Unique source reference' }, { key:'evidence', label:'Settlement basis evidence reference' },
      ] }, !rates.length)}>
        {d.revenue.map(row => <RecordLine key={row.id} title={row.reference} description={flow(row.direction) + ' · ' + day(row.earned_on)}
          status={row.settled_at ? 'Settled' : row.approved_by ? 'Outstanding' : 'Pending approval'} value={money(row.amount_cents)}
          actions={<RecordActions actions={[
            open('Revenue evidence', <p className="break-words text-sm">{row.evidence}<br />Qualifying amount {money(row.basis_cents)}
              <br />Rate record {row.rate_id}{row.settlement_ref && <><br />Settlement reference {row.settlement_ref}</>}</p>),
            ...(superAdmin && row.created_by !== me?.id && !row.settled_at ? [
              row.approved_by ? action('settle_revenue','Confirm settlement',row.id,[{ key:'reference', label:'Bank settlement reference' }],
                'Confirm only after verifying that the funds cleared. This records the settlement.')
                : action('approve_revenue','Approve earned amount',row.id),
            ] : []),
          ]} />} />)}
        {!d.revenue.length && <Empty>No earned amounts recorded.</Empty>}
      </Section>
    </>}

    {command && <Modal open title={command.title} onClose={() => { if (!busy) setCommand(null); }}>
      <form className="space-y-4" onSubmit={submit}>
        {command.explanation && <p className="text-sm text-muted">{command.explanation}</p>}
        {error && <Alert tone="red">{error}</Alert>}
        {command.fields?.map(field => <Field key={field.key} label={field.label}>
          {field.options ? <Select name={field.key} required={!field.optional} defaultValue="">
            <option value="">Select</option>{field.options.map(([value,title]) => <option key={value} value={value}>{title}</option>)}
          </Select> : <Input name={field.key} required={!field.optional} type={field.type || 'text'}
            min={field.type === 'number' ? 1 : undefined} maxLength={500} />}
        </Field>)}
        <div className="flex flex-wrap gap-2"><Button type="submit" loading={busy}>Confirm</Button>
          <Button type="button" variant="secondary" disabled={busy} onClick={() => setCommand(null)}>Cancel</Button></div>
      </form>
    </Modal>}
    {preview && <Modal open title={preview.title} onClose={() => setPreview(null)}>{preview.content}</Modal>}
  </div>;
}
