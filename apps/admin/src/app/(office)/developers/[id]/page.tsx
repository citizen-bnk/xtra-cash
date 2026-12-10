'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Alert, Button, Card, Field, Input, Loading, PageHeader, RecordActions, RecordLine, useApi, useAuth, useClient } from '@xtra/ui';

type Detail = { developer: { email: string; organization: string | null; suspended_at: string | null; status: string; notes: string; created_at: string };
  activity: Array<{ id: string; actor: string; kind: string; details: Record<string, unknown>; created_at: string }> };

export default function DeveloperPage() {
  const { id } = useParams<{ id: string }>();
  const { me } = useAuth();
  const superAdmin = !!me?.roles.includes('SUPER_ADMIN');
  const client = useClient();
  const route = '/admin/developers/' + id;
  const detail = useApi(c => c.request<Detail>('GET', route), [route]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  async function command(action: string, reason?: string) {
    if (busy) return;
    setBusy(true); setError(''); setMessage('');
    try {
      await client.request('POST', route, action === 'organization' ? { action, organization: reason } : { action, ...(reason ? { reason } : {}) });
      setMessage('Saved and recorded in the audit log.'); await detail.reload();
    } catch (e) { setError(e instanceof Error ? e.message : 'The change could not be saved.'); }
    finally { setBusy(false); }
  }
  async function saveNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const note = String(new FormData(event.currentTarget).get('reason') ?? '').trim();
    if (note) await command('note', note);
  }

  if (detail.loading) return <Loading />;
  if (!detail.data) return <Alert tone="red">{detail.error || 'Developer record not found.'}</Alert>;
  const d = detail.data.developer;
  return <div className="space-y-5">
    <Link href="/developers" className="text-sm font-semibold text-brand-purple hover:underline">← Developer operations</Link>
    <div className="flex flex-wrap items-start justify-between gap-3"><PageHeader title={d.organization || d.email} subtitle={d.email} />
      <RecordActions label="Developer actions" actions={[
        { label: 'Edit organization', onSelect: () => { const value = window.prompt('Organization name', d.organization || ''); if (value?.trim()) void command('organization', value.trim()); } },
        ...(superAdmin ? [d.suspended_at ? { label: 'Restore access', onSelect: () => { const reason = window.prompt('Reason for restoring access'); if (reason?.trim()) void command('restore', reason.trim()); } } : { label: 'Suspend access', onSelect: () => { const reason = window.prompt('Reason for suspending access'); if (reason?.trim()) void command('suspend', reason.trim()); } }] : []),
      ]} />
    </div>
    {error && <Alert tone="red">{error}</Alert>}{message && <Alert tone="green">{message}</Alert>}
    <Alert tone="amber">This MVP stores developer contact records and access status locally. API key issuance, contracts, billing, support cases, and usage monitoring remain inactive until XTRA-API is connected.</Alert>
    <section className="grid gap-4 lg:grid-cols-2"><Card className="space-y-3"><h2 className="font-bold">Developer record</h2>
      <RecordLine title="Contact" description={d.email} status={d.suspended_at ? 'Suspended' : 'Active'} />
      <RecordLine title="Organization" description={d.organization || 'Not set'} />
      <RecordLine title="Added" description={new Date(d.created_at).toLocaleDateString('en-ZA')} />
      {d.suspended_at && <RecordLine title="Access suspended" description={new Date(d.suspended_at).toLocaleString('en-ZA')} status="Suspended" />}
      {!!d.notes && <div className="rounded-lg bg-violet-50 p-3 text-sm"><b>Latest note</b><p className="mt-1">{d.notes}</p></div>}
    </Card><Card className="space-y-3"><h2 className="font-bold">Internal note</h2><form className="space-y-3" onSubmit={saveNote}><Field label="Note"><Input name="reason" required minLength={3} maxLength={1500} defaultValue={d.notes} /></Field><Button loading={busy}>Save note</Button></form><p className="text-xs text-muted">Notes and access changes are audit logged with the acting administrator.</p></Card></section>
    <Card className="space-y-3"><h2 className="font-bold">Recent activity</h2>{detail.data.activity.map(row => <RecordLine key={row.id} title={row.kind.replaceAll('.', ' · ')} description={`${row.actor || 'System'} · ${new Date(row.created_at).toLocaleString('en-ZA')}`} />)}{!detail.data.activity.length && <p className="text-sm text-muted">No activity recorded yet.</p>}</Card>
  </div>;
}
