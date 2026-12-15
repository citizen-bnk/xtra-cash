'use client';

import { useState } from 'react';
import { formatZAR } from '@xtra/shared';
import { Alert, Button, Card, Field, Input, useAction, useApi, useAuth } from '@xtra/ui';

type Commitment = { required: boolean; commitmentCents: number | null; commitmentRateBps: number | null; agreementReference: string | null; paidAt: string | null };

export function FeeCommitment({ lenderId }: { lenderId: string }) {
  const path = '/admin/lenders/' + lenderId + '/fee-commitment';
  const data = useApi(c => c.request<Commitment>('GET', path));
  if (data.error) return <Alert tone="red">{data.error}</Alert>;
  if (!data.data?.required) return null;
  return <Details key={JSON.stringify(data.data)} value={data.data} path={path} reload={()=>void data.reload()} />;
}

function Details({ value, path, reload }: { value: Commitment; path: string; reload: ()=>void }) {
  const { client } = useAuth();
  const [reference,setReference] = useState('');
  const [verified,setVerified] = useState(false);
  const confirm = useAction(async()=>{
    await client.request('POST', path+'/payment', {paymentReference: reference, amountCents: value.commitmentCents});
    reload();
  });
  return <Card><details>
    <summary className="cursor-pointer font-bold">Platform fee commitment · {value.paidAt?'Paid':value.commitmentCents == null?'Awaiting funding':formatZAR(value.commitmentCents)+' pending'}</summary>
    <div className="mt-3 space-y-3">
      {value.commitmentCents != null && <>
        <p className="text-sm text-muted">Reference · {value.agreementReference}</p>
        {!value.paidAt && <>
          <Field label="Bank payment reference"><Input value={reference} maxLength={120} onChange={e=>setReference(e.target.value)}/></Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={verified} onChange={e=>setVerified(e.target.checked)}/> I verified this payment in the bank account</label>
          <Button size="sm" loading={confirm.loading} disabled={!verified || reference.trim().length<3} onClick={()=>confirm.run()}>Confirm payment</Button>
        </>}
      </>}
      {confirm.error && <Alert tone="red">{confirm.error}</Alert>}
    </div>
  </details></Card>;
}
