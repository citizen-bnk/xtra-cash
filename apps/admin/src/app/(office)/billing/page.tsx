'use client';
import { useState } from 'react';
import { formatZAR } from '@xtra/shared';
import { Alert, Button, Field, Input, Loading, Modal, MoneyInput, PageHeader, Select, Table, useAction, useApi, useClient } from '@xtra/ui';

type Price = {
  code: string; label: string; amountCents: number; interval: 'MONTHLY' | 'ONE_OFF';
  dueDays: number; graceDays: number; version: number; effectiveAt: string | null;
  status: 'DRAFT' | 'ACTIVE' | 'RETIRED'; reason: string;
};

export default function BillingPricingPage() {
  const client = useClient();
  const catalogue = useApi(c => c.request<{ prices: Price[]; history: Price[] }>('GET', '/admin/billing/pricing'));
  const [editing, setEditing] = useState<Price | null>(null);
  const [amount, setAmount] = useState<number | null>(null);
  const edit = (price: Price) => { setEditing(price); setAmount(price.amountCents); };
  const save = useAction(async (form: HTMLFormElement) => {
    if (!editing || amount === null) return;
    const data = new FormData(form);
    await client.request('POST', '/admin/billing/pricing', {
      code: String(data.get('code')), label: String(data.get('label')), amountCents: amount,
      interval: data.get('interval'), dueDays: Number(data.get('dueDays')), graceDays: Number(data.get('graceDays')),
      status: data.get('status'), reason: String(data.get('reason')), previousVersion: editing.version,
    });
    setEditing(null);
    await catalogue.reload();
  });
  return <div className="space-y-5">
    <PageHeader title="Billing prices" subtitle="Maintain subscriptions and fees. Each change creates a new version."
      actions={<Button onClick={() => edit({ code: '', label: '', amountCents: 0, interval: 'MONTHLY',
        dueDays: 14, graceDays: 7, version: 0, effectiveAt: null, status: 'DRAFT', reason: '' })}>Add price</Button>} />
    {catalogue.error && <Alert tone="red">{catalogue.error}</Alert>}
    {catalogue.loading && !catalogue.data && <Loading />}
    {catalogue.data && <>
      <Table rows={catalogue.data.prices} empty="No plans or fees" columns={[
        { header: 'Plan or fee', cell: row => row.label },
        { header: 'Price', cell: row => formatZAR(row.amountCents) },
        { header: 'Billing', cell: row => row.interval === 'MONTHLY' ? 'Monthly' : 'Once-off' },
        { header: 'Due / grace', cell: row => row.dueDays + ' / ' + row.graceDays + ' days' },
        { header: 'Status', cell: row => row.status },
        { header: 'Version', cell: row => row.version },
        { header: 'Action', cell: row => <Button size="sm" variant="secondary" onClick={() => edit(row)}>Edit price</Button> },
      ]} />
      <details className="space-y-3">
        <summary className="cursor-pointer font-semibold">Price history</summary>
        <Table rows={catalogue.data.history} empty="No versions" columns={[
          { header: 'Code', cell: row => row.code },
          { header: 'Version', cell: row => row.version },
          { header: 'Price', cell: row => formatZAR(row.amountCents) },
          { header: 'Status', cell: row => row.status },
          { header: 'Effective (SAST)', cell: row => row.effectiveAt
            ? new Date(row.effectiveAt).toLocaleString('en-ZA', { timeZone: 'Africa/Johannesburg' }) : 'Starter proposal' },
          { header: 'Reason', cell: row => row.reason },
        ]} />
      </details>
    </>}
    {editing && <Modal open title={editing.version ? 'Edit price' : 'Add price'} onClose={() => { if (!save.loading) setEditing(null); }}>
      <form className="space-y-3" onSubmit={event => { event.preventDefault(); void save.run(event.currentTarget); }}>
        <Field label="Price code"><Input name="code" required maxLength={40} pattern="[A-Z][A-Z0-9_]{2,39}" readOnly={!!editing.version} defaultValue={editing.code} /></Field>
        <Field label="Name"><Input name="label" required minLength={2} maxLength={100} defaultValue={editing.label} /></Field>
        <Field label="Price (ZAR)"><MoneyInput cents={amount} onCents={setAmount} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Billing"><Select name="interval" defaultValue={editing.interval}><option value="MONTHLY">Monthly</option><option value="ONE_OFF">Once-off</option></Select></Field>
          <Field label="Status"><Select name="status" defaultValue={editing.status}><option value="DRAFT">Draft</option><option value="ACTIVE">Active in catalogue</option><option value="RETIRED">Retired</option></Select></Field>
          <Field label="Days until due"><Input name="dueDays" type="number" required min={0} max={120} defaultValue={editing.dueDays} /></Field>
          <Field label="Grace days"><Input name="graceDays" type="number" required min={0} max={120} defaultValue={editing.graceDays} /></Field>
        </div>
        <Field label="Reason for change"><Input name="reason" required minLength={3} maxLength={300} /></Field>
        {save.error && <Alert tone="red">{save.error}</Alert>}
        <Button type="submit" loading={save.loading} disabled={amount === null}>Save version</Button>
      </form>
    </Modal>}
  </div>;
}
