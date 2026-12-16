'use client';
import { useEffect, useState } from 'react';
import { Alert, Button, Card, Field, Input, useAction, useApi, useAuth, useToast } from '@xtra/ui';

type Policy = { commitmentBps: number; minimumBps: number; stepBps: number; bufferBps: number };
export function LoanPolicySettings() {
  const { client } = useAuth();
  const toast = useToast();
  const query = useApi(c => c.request<Policy>('GET', '/admin/loan-policy'));
  const [policy, setPolicy] = useState<Policy | null>(null);
  useEffect(() => { if (query.data) setPolicy(query.data); }, [query.data]);
  const save = useAction(async () => {
    const saved = await client.request<Policy>('PUT', '/admin/loan-policy', policy);
    setPolicy(saved); toast('Loan settings saved');
  });
  const fields: [keyof Policy, string, number, number][] = [
    ['commitmentBps','Platform fee commitment (%)',1,100],
    ['minimumBps','Minimum as share of province funds (%)',0,2.5],
    ['stepBps','Slider increment (%)',0.01,2.5],
    ['bufferBps','Upper limit buffer (%)',0,10],
  ];
  return <Card className="space-y-4"><div><h2 className="font-bold">Loan limits and commitment</h2><p className="text-sm text-muted">Defaults apply to new lender commitments and provincial loan sliders.</p></div>
    {query.error && <Alert tone="red">{query.error}</Alert>}
    {policy && <><div className="grid gap-3 sm:grid-cols-2">{fields.map(([key,label,min,max]) => { const value=policy[key]/100; const set=(n:number)=>setPolicy({...policy,[key]:Math.round(Math.max(min,Math.min(max,Number.isFinite(n)?n:min))*100)}); return <Field key={key} label={label} hint={`Allowed range: ${min}%–${max}%`}><div className="space-y-2"><input aria-label={label} type="range" min={min} max={max} step="0.01" value={value} onChange={e=>set(Number(e.target.value))} className="w-full accent-violet-700"/><div className="flex items-center gap-2"><Input type="number" min={min} max={max} step="0.01" value={value} onChange={e=>set(Number(e.target.value))} onBlur={e=>set(Number(e.target.value))}/><span className="text-sm text-muted">%</span></div></div></Field>; })}</div>
      {save.error && <Alert tone="red">{save.error}</Alert>}<Button loading={save.loading} onClick={()=>save.run()}>Save loan settings</Button></>}
  </Card>;
}
