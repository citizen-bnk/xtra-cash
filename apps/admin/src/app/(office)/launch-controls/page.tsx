'use client';

import { useState } from 'react';
import { LAUNCH_FEATURES, LAUNCH_MODES, type LaunchMode, type LaunchRecord } from '@xtra/shared';
import { Alert, Button, Card, Field, Loading, Modal, PageHeader, Select, Textarea, useApi, useAuth } from '@xtra/ui';

const labels: Record<LaunchMode, string> = { LIVE: 'Live', MAINTENANCE: 'Maintenance', OFF: 'Coming soon', HIDDEN: 'Hidden' };
const colors: Record<LaunchMode, string> = {
  LIVE: 'bg-emerald-100 text-emerald-900',
  MAINTENANCE: 'bg-amber-100 text-amber-900',
  OFF: 'bg-violet-100 text-violet-900',
  HIDDEN: 'bg-slate-200 text-slate-900',
};

export default function LaunchControlsPage() {
  const { client, me } = useAuth();
  const allowed = me?.roles.includes('SUPER_ADMIN') ?? false;
  const records = useApi(c => allowed ? c.request<LaunchRecord[]>('GET', '/admin/launch-controls') : Promise.resolve([]), [allowed]);
  const [selected, setSelected] = useState<LaunchRecord | null>(null);
  const [mode, setMode] = useState<LaunchMode>('LIVE');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function save() {
    if (!selected) return;
    setBusy(true);
    setError('');
    try {
      const updated = await client.request<LaunchRecord>('PUT', '/admin/launch-controls/' + selected.feature, {
        mode, reason, expectedMode: selected.mode, expectedChangedAt: selected.changedAt,
      });
      records.setData(current => current?.map(row => row.feature === updated.feature ? updated : row));
      setNotice(LAUNCH_FEATURES[updated.feature].label + ' is now ' + labels[updated.mode].toLowerCase() + '.');
      setSelected(null);
      void records.reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not change feature status.');
      void records.reload();
    } finally {
      setBusy(false);
    }
  }

  if (!allowed) return <Alert tone="red">Launch controls require super-admin access.</Alert>;
  return <div className="space-y-4">
    <PageHeader title="Launch controls" subtitle="Choose which features accept new activity." actions={<Button variant="secondary" onClick={records.reload}>Refresh</Button>} />
    {notice && <Alert tone="green">{notice}</Alert>}
    {records.error && <Alert tone="red">{records.error}</Alert>}
    {!records.data && records.loading && <Loading />}
    {records.data && <Card className="divide-y divide-slate-200">
      {records.data.map(row => <div key={row.feature} className="flex flex-wrap items-center gap-3 py-3">
        <div className="min-w-0 flex-1 basis-52">
          <h2 className="font-bold text-ink">{LAUNCH_FEATURES[row.feature].label}</h2>
          <p className="text-sm text-muted">{LAUNCH_FEATURES[row.feature].scope}</p>
        </div>
        <span className={'rounded-full px-2.5 py-1 text-xs font-semibold ' + colors[row.mode]}>{labels[row.mode]}</span>
        <Button size="sm" variant="secondary" aria-label={'Change ' + LAUNCH_FEATURES[row.feature].label} onClick={() => {
          setSelected(row); setMode(row.mode); setReason(''); setError(''); setNotice('');
        }}>Change</Button>
      </div>)}
    </Card>}
    <Modal open={!!selected} onClose={() => { if (!busy) setSelected(null); }} title={selected ? LAUNCH_FEATURES[selected.feature].label : 'Change feature status'}>
      <form className="space-y-4" onSubmit={event => { event.preventDefault(); void save(); }}>
        <Field label="Status"><Select value={mode} onChange={event => setMode(event.target.value as LaunchMode)}>
          {LAUNCH_MODES.map(value => <option key={value} value={value}>{labels[value]}</option>)}
        </Select></Field>
        <p className="text-sm text-muted">{mode === 'LIVE' ? 'Allows new activity.' : mode === 'MAINTENANCE' ? 'Pauses new activity and tells customers to try again later.' : mode === 'OFF' ? 'Keeps the feature visible with a “Coming soon” status and blocks new activity.' : 'Hides the feature from customer and staff navigation and blocks new activity.'}</p>
        <Field label="Reason for change"><Textarea required minLength={5} maxLength={300} value={reason} onChange={event => setReason(event.target.value)} /></Field>
        {error && <Alert tone="red">{error}</Alert>}
        <Button type="submit" loading={busy} disabled={!selected || mode === selected.mode || reason.trim().length < 5}>Save status</Button>
      </form>
    </Modal>
  </div>;
}
