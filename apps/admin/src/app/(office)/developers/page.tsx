'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { Alert, Button, Card, Field, Input, Loading, PageHeader, RecordActions, RecordLine, useApi, useClient } from '@xtra/ui';

type Developer = { id: string; email: string; organization: string | null; suspended_at: string | null; has_billing: boolean };

export default function DevelopersPage() {
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [create, setCreate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const client = useClient();
  const data = useApi(c => c.request<{ developers: Developer[]; next: string | null; capabilities?: string[] }>('GET', '/admin/developers?' + new URLSearchParams({ q: search })), [search]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const values = new FormData(event.currentTarget);
    setBusy(true); setError('');
    try {
      await client.request('POST', '/admin/developers', { email: String(values.get('email') ?? ''), organization: String(values.get('organization') ?? '') });
      setCreate(false); setMessage('Developer added to the local operations registry.'); await data.reload();
    } catch (e) { setError(e instanceof Error ? e.message : 'The developer could not be added.'); }
    finally { setBusy(false); }
  }

  return <div className="space-y-5">
    <PageHeader title="Developer operations" subtitle="Maintain the XTRA-CASH developer registry and access status." actions={<Button onClick={() => { setCreate(true); setError(''); }}>Add developer</Button>} />
    <Alert tone="amber">MVP is active for developer records, notes, and access suspension. API keys, agreements, support cases, usage and billing still require the XTRA-API service.</Alert>
    {message && <Alert tone="green">{message}</Alert>}{error && !create && <Alert tone="red">{error}</Alert>}
    <Card className="space-y-3">
      <form className="flex flex-wrap items-end gap-3" onSubmit={e => { e.preventDefault(); setSearch(q.trim()); }}>
        <Field label="Email or organization"><Input value={q} onChange={e => setQ(e.target.value)} type="search" maxLength={160} /></Field>
        <Button type="submit" variant="secondary">Search</Button>
        {search && <Button type="button" variant="ghost" onClick={() => { setQ(''); setSearch(''); }}>Clear</Button>}
      </form>
      {data.loading ? <Loading /> : data.error ? <Alert tone="red">{data.error}</Alert> : <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-white">
        {data.data?.developers.map(row => <RecordLine key={row.id} title={<Link className="font-bold hover:underline" href={'/developers/' + row.id}>{row.organization || row.email}</Link>}
          description={row.organization ? row.email : 'Developer account'} status={row.suspended_at ? 'Suspended' : 'Active'}
          actions={<RecordActions label={'Developer actions for ' + row.email} actions={[{ label: 'Manage developer', href: '/developers/' + row.id }]} />} />)}
        {!data.data?.developers.length && <p className="p-5 text-sm text-muted">No developer records yet. Add a developer to begin the local registry.</p>}
      </div>}
    </Card>
    <p className="text-xs text-muted">No sample developer records are inserted. All changes are attributed in the platform audit log.</p>
    {create && <div className="fixed inset-0 z-50 grid place-items-center bg-black/45 p-4"><Card className="w-full max-w-lg space-y-4"><div className="flex items-center justify-between"><h2 className="text-lg font-bold">Add developer</h2><button onClick={() => setCreate(false)} aria-label="Close">×</button></div>{error && <Alert tone="red">{error}</Alert>}<form className="space-y-4" onSubmit={submit}><Field label="Organization"><Input name="organization" required minLength={2} maxLength={180} /></Field><Field label="Contact email"><Input name="email" type="email" required maxLength={254} /></Field><div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={() => setCreate(false)}>Cancel</Button><Button type="submit" loading={busy}>Save developer</Button></div></form></Card></div>}
  </div>;
}
