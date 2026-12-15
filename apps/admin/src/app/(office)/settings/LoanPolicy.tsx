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
  const fields: [keyof Policy, string, number][] = [
    ['commitmentBps','Platform fee commitment (%)',100],
    ['minimumBps','Minimum as share of province funds (%)',2.5],
    ['stepBps','Slider increment (%)',2.5],
    ['bufferBps','Upper limit buffer (%)',10],
  ];
  return <Card className="space-y-4"><div><h2 className="font-bold">Loan limits and commitment</h2><p className="text-sm text-muted">Defaults apply to new lender commitments and provincial loan sliders.</p></div>
    {query.error && <Alert tone="red">{query.error}</Alert>}
    {policy && <><div className="grid gap-3 sm:grid-cols-2">{fields.map(([key,label,max]) => <Field key={key} label={label}><Input type="number" min={key==='commitmentBps'||key==='stepBps'?0.01:0} max={max} step="0.01" value={policy[key]/100} onChange={e=>setPolicy({...policy,[key]:Math.round(Number(e.target.value)*100)})}/></Field>)}</div>
      {save.error && <Alert tone="red">{save.error}</Alert>}<Button loading={save.loading} onClick={()=>save.run()}>Save loan settings</Button></>}
  </Card>;
}
