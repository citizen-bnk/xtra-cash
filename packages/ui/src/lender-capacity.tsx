'use client';

import { useState } from 'react';
import { formatZAR } from '@xtra/shared';
import { useAction, useApi, useAuth } from './api';
import { Alert, Button, Card } from './components';
import { BoundedSlider } from './bounded-slider';

const allocations = [
  ['bnplLimit', 'BNPL allocation'],
  ['personalLimit', 'Personal loan allocation'],
  ['guaranteeLimit', 'Guarantee allocation'],
  ['bnplCustomerLimit', 'BNPL cap per customer'],
] as const;
type Limits = Record<(typeof allocations)[number][0], number>;
type Capacity = { [K in keyof Limits]: number | null } & {
  configured: boolean;
  availableCents: number;
  bnplCommitted: number;
  personalCommitted: number;
};

export function LenderCapacity({ path }: { path: string }) {
  const capacity = useApi(c => c.request<Capacity>('GET', path), [path]);
  if (capacity.error) return <Alert tone="red">{capacity.error}</Alert>;
  if (!capacity.data) return null;
  return <CapacityEditor key={path+JSON.stringify(capacity.data)} value={capacity.data} path={path} onSaved={() => void capacity.reload()} />;
}

function CapacityEditor({ value, path, onSaved }: { value: Capacity; path: string; onSaved: () => void }) {
  const { client } = useAuth();
  const [goal, setGoal] = useState('GROW_BOOK');
  const [suggestion, setSuggestion] = useState<{ source:string; limits:Limits } | null>(null);
  const advise = useAction(async () => {
    setSuggestion(await client.request<{source:string;limits:Limits}>('POST','/lender/capacity/advice',{goal}));
  });
  const [limits, setLimits] = useState<Limits>({
    bnplLimit: value.bnplLimit ?? 0,
    personalLimit: value.personalLimit ?? 0,
    guaranteeLimit: value.guaranteeLimit ?? 0,
    bnplCustomerLimit: value.bnplCustomerLimit ?? 0,
  });
  const save = useAction(async () => {
    await client.request('PUT', path, limits);
    onSaved();
  });
  const budget = value.availableCents + value.bnplCommitted + value.personalCommitted;
  const allocationMax = (key: keyof Limits) => key === 'bnplCustomerLimit' ? limits.bnplLimit : Math.max(0, budget - (limits.bnplLimit + limits.personalLimit + limits.guaranteeLimit - limits[key]));
  return <Card className="mb-4">
    <details>
      <summary className="cursor-pointer font-bold text-ink">Funding allocations {value.configured ? '· Active' : '· Set limits'}</summary>
      <div className="mt-3 space-y-3">
        <p className="text-sm text-ink">Lender funds available {formatZAR(value.availableCents)} � Unallocated {formatZAR(Math.max(0,budget-limits.bnplLimit-limits.personalLimit-limits.guaranteeLimit))}</p>
        {path==='/lender/capacity' && <div className="space-y-2 rounded-xl border border-line bg-surface p-3">
          <label className="block text-sm font-semibold">Lending goal<select value={goal} onChange={e=>{setGoal(e.target.value);setSuggestion(null);}} className="mt-1 h-10 w-full rounded-xl border border-line bg-white px-3"><option value="GROW_BOOK">Grow loan book</option><option value="RETURNS">Grow returns</option><option value="LIQUIDITY">Protect liquidity</option><option value="WELCOME">Grow welcome BNPL</option></select></label>
          <Button size="sm" variant="secondary" loading={advise.loading} onClick={()=>advise.run()}>Get advisor recommendation</Button>
          {suggestion && <div className="space-y-2"><p className="text-xs text-muted">{suggestion.source==='ai'?'AI recommendation':'Guided suggestion'} · BNPL {formatZAR(suggestion.limits.bnplLimit,{decimals:false})} · Personal {formatZAR(suggestion.limits.personalLimit,{decimals:false})}</p><Button size="sm" onClick={()=>{setLimits(previous=>{const g=previous.guaranteeLimit; const b=Math.min(Math.max(value.bnplCommitted,suggestion.limits.bnplLimit),Math.max(value.bnplCommitted,budget-g-value.personalCommitted)); const p=Math.min(Math.max(value.personalCommitted,suggestion.limits.personalLimit),Math.max(value.personalCommitted,budget-g-b)); return {bnplLimit:b,personalLimit:p,guaranteeLimit:g,bnplCustomerLimit:Math.min(b,suggestion.limits.bnplCustomerLimit)};});setSuggestion(null);}}>Apply to sliders</Button></div>}
          {advise.error && <Alert tone="red">{advise.error}</Alert>}
        </div>}
        <div className="grid gap-3 sm:grid-cols-2">
          {allocations.map(([key, label]) => <BoundedSlider key={key} label={label} value={limits[key]} min={key==='bnplLimit'?value.bnplCommitted:key==='personalLimit'?value.personalCommitted:0} max={allocationMax(key)} step={100} format={c=>formatZAR(c,{decimals:false})} onChange={amount => setLimits(previous => ({ ...previous, [key]: amount, ...(key==='bnplLimit'?{bnplCustomerLimit:Math.min(previous.bnplCustomerLimit,amount)}:{}) }))}/>)}
        </div>
        {value.configured && <div className="grid gap-2 text-sm text-ink sm:grid-cols-2">
          <p>BNPL remaining {formatZAR((value.bnplLimit ?? 0) - value.bnplCommitted)}</p>
          <p>Personal loans remaining {formatZAR((value.personalLimit ?? 0) - value.personalCommitted)}</p>
        </div>}
        <p className="text-sm text-ink">Repayments don’t reset these caps. The guarantee allocation is reserved for a later release.</p>
        {save.error && <Alert tone="red">{save.error}</Alert>}
        <Button size="sm" loading={save.loading} onClick={() => save.run()}>Save allocations</Button>
      </div>
    </details>
  </Card>;
}
