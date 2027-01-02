'use client';

import { useState } from 'react';
import { Alert, Button, Card, Field, MoneyInput, Select } from './components';
import { useAction, useApi, useAuth } from './api';

type Product = 'PERSONAL' | 'BNPL';
type Model = 'UNDECIDED' | 'PROVIDER_LED' | 'CREDIT_MALL';
type FeeBasis = 'NOT_AGREED' | 'NO_UPFRONT_PROPOSED' | 'FIXED_UPFRONT_PROPOSED';
type Preparation = {
  product: Product;
  status: 'PREPARATION_ONLY';
  proposedModel: Model;
  proposedFeeBasis: FeeBasis;
  proposedFeeCents: number | null;
  plannedCapacityCents: number | null;
  version: number;
};

export function LenderProductPreparation({ lenderId }: { lenderId?: string }) {
  const path = lenderId ? `/admin/lenders/${lenderId}/product-preparations` : '/lender/product-preparations';
  const result = useApi(c => c.request<Preparation[]>('GET', path), [path]);
  return <section id="product-preparations" className="space-y-3 scroll-mt-6">
    <div>
      <h2 className="text-lg font-bold">Product preparation</h2>
      <p className="text-sm text-muted">Configure personal loans and buy now, pay later independently for review.</p>
    </div>
    <Alert tone="blue" title="Preparation only">
      Saving a proposal does not activate a product, create a payment obligation, confirm funding, authorize a credit decision or publish an offer.
      Each product needs its own approved agreement, lender decision authority, funding route and applicable release checks.
      A BNPL deposit is not required to prepare personal-loan configuration.
    </Alert>
    {result.error && <Alert tone="red">{result.error} <Button variant="secondary" size="sm" onClick={() => void result.reload()}>Retry</Button></Alert>}
    {!result.data && !result.error && <p className="text-sm text-muted">Loading product preparations…</p>}
    <div className="grid gap-3 md:grid-cols-2">
      {result.data?.map(value => <ProductCard key={`${path}:${value.product}:${value.version}`} value={value} path={path} onSaved={() => void result.reload()} />)}
    </div>
  </section>;
}

function ProductCard({ value, path, onSaved }: { value: Preparation; path: string; onSaved: () => void }) {
  const { client } = useAuth();
  const [model, setModel] = useState(value.proposedModel);
  const [feeBasis, setFeeBasis] = useState(value.proposedFeeBasis);
  const [fee, setFee] = useState(value.proposedFeeCents);
  const [capacity, setCapacity] = useState(value.plannedCapacityCents);
  const [saved, setSaved] = useState(false);
  const save = useAction(async () => {
    await client.request<Preparation>('PUT', `${path}/${value.product}`, {
      version: value.version, proposedModel: model, proposedFeeBasis: feeBasis,
      proposedFeeCents: feeBasis === 'FIXED_UPFRONT_PROPOSED' ? fee : null,
      plannedCapacityCents: capacity,
    });
    setSaved(true);
    onSaved();
  });
  const maxMoney = 2147483647;
  const valid = (capacity === null || (capacity >= 0 && capacity <= maxMoney))
    && (feeBasis !== 'FIXED_UPFRONT_PROPOSED' || (fee !== null && fee > 0 && fee <= maxMoney));
  const changed = model !== value.proposedModel || feeBasis !== value.proposedFeeBasis
    || (feeBasis === 'FIXED_UPFRONT_PROPOSED' ? fee : null) !== value.proposedFeeCents || capacity !== value.plannedCapacityCents;
  return <Card className="space-y-3">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div><h3 className="font-bold">{value.product === 'PERSONAL' ? 'Personal loans' : 'BNPL'}</h3>
        <p className="text-xs text-muted">{value.product === 'PERSONAL' ? 'Application, lender assessment and agreed payout route' : 'Merchant purchases and separately approved BNPL capacity'}</p>
      </div>
      <span className="rounded-full bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-900">Preparation · not live</span>
    </div>
    <Field label="Proposed operating model">
      <Select value={model} onChange={e => setModel(e.target.value as Model)}>
        <option value="UNDECIDED">Not selected</option>
        <option value="PROVIDER_LED">Provider-led / lender-controlled</option>
        <option value="CREDIT_MALL">Credit Mall</option>
      </Select>
    </Field>
    <Field label="Proposed upfront fee arrangement" hint="For planning only; not an invoice or confirmed receipt.">
      <Select value={feeBasis} onChange={e => { const next = e.target.value as FeeBasis; setFeeBasis(next); if (next !== 'FIXED_UPFRONT_PROPOSED') setFee(null); }}>
        <option value="NOT_AGREED">Not yet agreed</option>
        <option value="NO_UPFRONT_PROPOSED">Propose no upfront fee</option>
        <option value="FIXED_UPFRONT_PROPOSED">Propose a fixed upfront fee</option>
      </Select>
    </Field>
    {feeBasis === 'FIXED_UPFRONT_PROPOSED' && <Field label="Proposed fee amount"><MoneyInput cents={fee} onCents={setFee} /></Field>}
    <Field label="Planned lending capacity" hint="A planning figure only. It is not available funds."><MoneyInput cents={capacity} onCents={setCapacity} /></Field>
    <p className="rounded-xl bg-surface p-3 text-xs text-muted">Before any release: approved product terms and fees, verified lender authority, suitable payment and collection route, verified capacity, legal/compliance review and isolated acceptance tests. No activation here.</p>
    {save.error && <Alert tone="red">{save.error}</Alert>}
    <Button size="sm" loading={save.loading} disabled={!valid || !changed || saved} onClick={() => save.run()}>Save {value.product === 'PERSONAL' ? 'personal-loan' : 'BNPL'} preparation</Button>
    {saved && <p className="text-sm text-muted">Saved. Product remains in preparation.</p>}
  </Card>;
}
