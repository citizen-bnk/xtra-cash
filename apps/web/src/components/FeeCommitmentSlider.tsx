'use client';
import { useState } from 'react';
import { formatZAR } from '@xtra/shared';
import { Alert, BoundedSlider, Button, Card, useAction, useApi, useAuth } from '@xtra/ui';

type Commitment = { required:boolean; commitmentCents:number|null; availableCents:number; agreementReference:string|null; paidAt:string|null };
export function FeeCommitmentSlider() {
  const data=useApi(c=>c.request<Commitment>('GET','/lender/fee-commitment'));
  if (data.error) return <Alert tone="red">{data.error}</Alert>;
  if (!data.data?.required || data.data.paidAt) return null;
  return <Editor key={JSON.stringify(data.data)} value={data.data} reload={()=>void data.reload()}/>;
}
function Editor({value,reload}:{value:Commitment;reload:()=>void}) {
  const {client}=useAuth();
  const [amount,setAmount]=useState(value.commitmentCents ?? 0);
  const save=useAction(async()=>{
    await client.request('PUT','/lender/fee-commitment/amount',{amountCents:amount}); reload();
  });
  return <Card className="mb-4 space-y-3">
    <h2 className="font-bold">Platform fee commitment</h2>
    {value.commitmentCents == null ? <p className="text-sm text-muted">Calculated when lender funds are confirmed.</p> : <>
      <p className="text-sm text-muted">Payment pending · {value.agreementReference}</p>
      <BoundedSlider label="Commitment" value={amount} min={value.commitmentCents} max={Math.max(value.commitmentCents,value.availableCents)} step={100} onChange={setAmount} format={n=>formatZAR(n,{decimals:false})}/>
      {amount>value.commitmentCents && <Button size="sm" loading={save.loading} onClick={()=>save.run()}>Save increase</Button>}
      {save.error && <Alert tone="red">{save.error}</Alert>}
    </>}
  </Card>;
}
