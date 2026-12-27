'use client';

import { useState } from 'react';
import Link from 'next/link';
import { LAUNCH_CATEGORIES, LAUNCH_FEATURES, LAUNCH_MODES, type LaunchCategory, type LaunchCategoryRecord, type LaunchMode, type LaunchRecord } from '@xtra/shared';
import { Alert, Button, Card, Loading, Modal, PageHeader, useApi, useAuth } from '@xtra/ui';
import { Check, ChevronDown, CirclePause, Ellipsis, Eye, EyeOff, Rocket, Wrench } from 'lucide-react';

const labels: Record<LaunchMode, string> = { LIVE: 'Live', MAINTENANCE: 'Paused', OFF: 'Coming soon', HIDDEN: 'Hidden' };
const descriptions: Record<LaunchMode, string> = {
  LIVE: 'People can see and use this feature.',
  MAINTENANCE: 'Visible, with new activity paused during maintenance.',
  OFF: 'Visible with a Coming soon label; new activity is paused.',
  HIDDEN: 'Removed from navigation and feature lists.',
};
const reasons = [
  { id: 'LAUNCH_READY', label: 'Ready for launch' },
  { id: 'MAINTENANCE', label: 'Maintenance or service issue' },
  { id: 'PARTNER_DEPENDENCY', label: 'Waiting for a partner connection' },
  { id: 'COMPLIANCE_REVIEW', label: 'Compliance or policy review' },
  { id: 'NOT_LAUNCHED', label: 'Not launched yet' },
  { id: 'RETIRED', label: 'Feature retired' },
] as const;
type ReasonCode = typeof reasons[number]['id'];

function Switch({ checked, label, disabled, onChange }: { checked: boolean; label: string; disabled?: boolean; onChange: () => void }) {
  return <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={onChange}
    className={`relative h-7 w-12 shrink-0 rounded-full transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600 disabled:opacity-50 ${checked ? 'bg-violet-700' : 'bg-slate-300'}`}>
    <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all ${checked ? 'left-6' : 'left-1'}`} />
  </button>;
}

export default function LaunchControlsPage() {
  const { client, me } = useAuth();
  const allowed = me?.roles.includes('SUPER_ADMIN') ?? false;
  const records = useApi(c => allowed ? c.request<LaunchRecord[]>('GET', '/admin/launch-controls') : Promise.resolve([]), [allowed]);
  const categories = useApi(c => allowed ? c.request<LaunchCategoryRecord[]>('GET', '/admin/launch-control-categories') : Promise.resolve([]), [allowed]);
  const providerCases = useApi(c => allowed ? c.request<{ id:string; status:string; referral_ready:boolean }[]>('GET','/admin/provider-onboarding/cases') : Promise.resolve([]), [allowed]);
  const [selected, setSelected] = useState<LaunchRecord | null>(null);
  const [mode, setMode] = useState<LaunchMode>('LIVE');
  const [reasonCode, setReasonCode] = useState<ReasonCode>('LAUNCH_READY');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [menuFeature, setMenuFeature] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<LaunchCategory | null>('lending');

  async function save(target: LaunchRecord, nextMode: LaunchMode, code: ReasonCode) {
    setBusy(true); setError(''); setNotice('');
    try {
      const updated = await client.request<LaunchRecord>('PUT', '/admin/launch-controls/' + target.feature, {
        mode: nextMode, reasonCode: code, expectedMode: target.mode, expectedChangedAt: target.changedAt,
      });
      records.setData(current => current?.map(row => row.feature === updated.feature ? updated : row));
      setNotice(`${LAUNCH_FEATURES[updated.feature].label} · ${labels[updated.mode]}.`);
      setSelected(null); setMenuFeature(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update this feature.');
      void records.reload();
    } finally { setBusy(false); }
  }

  async function setCategoryVisible(target: LaunchCategoryRecord) {
    setBusy(true); setError(''); setNotice('');
    try {
      const updated = await client.request<LaunchCategoryRecord>('PUT', '/admin/launch-control-categories/' + target.category, {
        visible: !target.visible, expectedVisible: target.visible, expectedChangedAt: target.changedAt,
      });
      categories.setData(current => current?.map(row => row.category === updated.category ? updated : row));
      setNotice(`${LAUNCH_CATEGORIES[updated.category].label} · ${updated.visible ? 'visible' : 'hidden'}.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update this category.');
      void categories.reload();
    } finally { setBusy(false); }
  }

  function openSettings(row: LaunchRecord) {
    setSelected(row); setMode(row.mode === 'HIDDEN' ? 'OFF' : row.mode);
    setReasonCode(row.mode === 'MAINTENANCE' ? 'MAINTENANCE' : row.mode === 'OFF' ? 'NOT_LAUNCHED' : 'LAUNCH_READY');
    setError(''); setNotice(''); setMenuFeature(null);
  }

  if (!allowed) return <Alert tone="red">Launch controls require super-admin access.</Alert>;
  if ((!records.data && records.loading) || (!categories.data && categories.loading)) return <Loading />;
  return <div className="space-y-4" onClick={() => menuFeature && setMenuFeature(null)}>
    <PageHeader title="Launch controls" subtitle="Show or hide whole groups, or control each feature separately." actions={<Button variant="secondary" onClick={() => { void records.reload(); void categories.reload(); }}>Refresh</Button>} />
    {notice && <Alert tone="green">{notice}</Alert>}
    {providerCases.data && <Card className="flex flex-wrap items-center gap-3 p-3"><span className="min-w-0 flex-1"><b className="block text-sm">Microlender provider onboarding</b><span className="text-xs text-muted">{providerCases.data.length} cases · {providerCases.data.filter(c=>c.referral_ready).length} ready for referral · provider approval does not switch on payment rails</span></span><Link href="/service-providers" className="rounded-lg border border-line px-3 py-2 text-xs font-bold text-brand-purple">Manage partners</Link></Card>}
    {(error || records.error || categories.error) && <Alert tone="red">{error || records.error || categories.error}</Alert>}
    {records.data && categories.data && <div className="space-y-3">
      {Object.entries(LAUNCH_CATEGORIES).map(([id, category]) => {
        const categoryId = id as LaunchCategory;
        const categoryRecord = categories.data!.find(row => row.category === categoryId) ?? { category: categoryId, visible: true, changedAt: null };
        const rows = records.data!.filter(row => LAUNCH_FEATURES[row.feature].category === categoryId);
        const isOpen = expanded === categoryId;
        return <Card key={id} className="overflow-visible p-0">
          <div className="flex min-h-[76px] items-center gap-3 px-4 py-3">
            <button type="button" aria-expanded={isOpen} onClick={() => setExpanded(isOpen ? null : categoryId)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-violet-50 text-violet-700"><ChevronDown className={`h-5 w-5 transition-transform ${isOpen ? 'rotate-180' : ''}`} /></span>
              <span className="min-w-0"><strong className="block text-sm font-black text-ink">{category.label}</strong><span className="block text-xs text-muted">{category.description} · {rows.length} features</span></span>
            </button>
            <span className={`hidden rounded-full px-2 py-1 text-[10px] font-bold sm:inline ${categoryRecord.visible ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>{categoryRecord.visible ? 'Visible' : 'Hidden'}</span>
            <Switch checked={categoryRecord.visible} disabled={busy} label={`${categoryRecord.visible ? 'Hide' : 'Show'} ${category.label}`} onChange={() => void setCategoryVisible(categoryRecord)} />
          </div>
          {isOpen && <div className="divide-y divide-slate-100 border-t border-slate-100">
            {rows.map(row => {
              const visible = row.mode !== 'HIDDEN';
              const Icon = row.mode === 'LIVE' ? Rocket : row.mode === 'MAINTENANCE' ? Wrench : row.mode === 'OFF' ? CirclePause : EyeOff;
              return <div key={row.feature} className="flex min-h-[68px] items-center gap-3 px-4 py-2.5 sm:pl-[4.25rem]">
                <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${row.mode === 'LIVE' ? 'bg-emerald-50 text-emerald-700' : 'bg-violet-50 text-violet-700'}`}><Icon className="h-4 w-4" /></span>
                <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-x-2"><h3 className="text-sm font-bold text-ink">{LAUNCH_FEATURES[row.feature].label}</h3><span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">{labels[row.mode]}</span>{row.changedAt === null && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">Default · unconfirmed</span>}</div><p className="truncate text-xs text-muted">{LAUNCH_FEATURES[row.feature].scope}</p></div>
                <div className="relative flex items-center gap-1" onClick={event => event.stopPropagation()}>
                  <span className="sr-only">Visible</span>
                  <Switch checked={visible} disabled={busy} label={`${visible ? 'Hide' : 'Show'} ${LAUNCH_FEATURES[row.feature].label}`} onChange={() => void save(row, visible ? 'HIDDEN' : 'OFF', visible ? 'RETIRED' : 'NOT_LAUNCHED')} />
                  <button type="button" aria-label={`More actions for ${LAUNCH_FEATURES[row.feature].label}`} aria-expanded={menuFeature === row.feature} onClick={() => setMenuFeature(menuFeature === row.feature ? null : row.feature)} className="grid h-10 w-10 place-items-center rounded-xl text-slate-600 hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-600"><Ellipsis className="h-5 w-5" /></button>
                  {menuFeature === row.feature && <div className="absolute right-0 top-11 z-20 w-52 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl">
                    <button type="button" onClick={() => openSettings(row)} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-semibold text-ink hover:bg-violet-50"><ChevronDown className="h-4 w-4" /> Availability settings</button>
                    <div className="flex items-center gap-2 px-3 py-2 text-xs text-muted"><Eye className="h-4 w-4" /> {visible ? 'Visible to users' : 'Hidden from users'}</div>
                  </div>}
                </div>
              </div>;
            })}
          </div>}
        </Card>;
      })}
    </div>}
    <Modal open={!!selected} onClose={() => { if (!busy) setSelected(null); }} title={selected ? `Availability · ${LAUNCH_FEATURES[selected.feature].label}` : 'Feature availability'}>
      {selected && <form className="space-y-4" onSubmit={event => { event.preventDefault(); void save(selected, mode, reasonCode); }}>
        <p className="text-sm text-muted">{LAUNCH_FEATURES[selected.feature].scope}</p>
        {selected.changedAt === null && <Alert tone="amber">This status is a default, not an explicit launch decision. Save the approved status and reason to record it. Moya requires explicit enablement for loan, card and bill intake.</Alert>}
        <fieldset className="space-y-2"><legend className="mb-2 text-sm font-bold text-ink">Choose status</legend>
          {LAUNCH_MODES.filter(value => value !== 'HIDDEN').map(value => <label key={value} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 ${mode === value ? 'border-violet-500 bg-violet-50' : 'border-slate-200'}`}>
            <input type="radio" name="feature-mode" value={value} checked={mode === value} onChange={() => setMode(value)} className="mt-0.5 h-4 w-4 accent-violet-700" />
            <span className="min-w-0 flex-1"><strong className="block text-sm text-ink">{labels[value]}</strong><span className="block text-xs text-muted">{descriptions[value]}</span></span>
            {mode === value && <Check className="h-4 w-4 text-violet-700" />}
          </label>)}
        </fieldset>
        <fieldset className="space-y-2"><legend className="mb-2 text-sm font-bold text-ink">Reason for the audit record</legend>
          {reasons.map(item => <label key={item.id} className="flex cursor-pointer items-center gap-2 text-sm text-ink"><input type="radio" name="reason-code" checked={reasonCode === item.id} onChange={() => setReasonCode(item.id)} className="h-4 w-4 accent-violet-700" />{item.label}</label>)}
        </fieldset>
        {error && <Alert tone="red">{error}</Alert>}
        <Button type="submit" loading={busy} disabled={!selected || (selected.changedAt !== null && mode === selected.mode && selected.mode !== 'HIDDEN')}>Save</Button>
      </form>}
    </Modal>
  </div>;
}
