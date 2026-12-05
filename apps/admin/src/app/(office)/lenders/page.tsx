'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { formatZAR } from '@xtra/shared';
import { Alert, Badge, Button, Field, Input, Loading, Modal, PageHeader, RecordActions, StatusBadge, Table, Tabs, useApi, useClient } from '@xtra/ui';
const WEB_URL = (process.env.NEXT_PUBLIC_WEB_URL ?? 'https://xtra-cash.vercel.app').replace(/\/$/, '');

export default function LendersPage() {
  const router = useRouter();
  const [adding,setAdding]=useState(false);
  const [working,setWorking]=useState(false);
  const [error,setError]=useState('');
  const [status, setStatus] = useState('');
  const lenders = useApi((c) => c.admin.lenders(status || undefined), [status]);
  const delivery=useApi(c=>c.request<{email:boolean}>('GET','/notifications/configuration'));
  const client = useClient();
  const openLenderSupport = async (lenderId: string) => {
    const tab = window.open('about:blank', '_blank');
    if (!tab) { window.alert('Allow pop-ups for this site to open the lender workspace.'); return; }
    try {
      const handoff = await client.request<{ code: string }>('POST', `/admin/lenders/${lenderId}/support-session`, {});
      tab.location.replace(`${WEB_URL}/support/lender#code=${encodeURIComponent(handoff.code)}`);
    } catch (error) {
      tab.close();
      window.alert(error instanceof Error ? error.message : 'Could not open lender workspace.');
    }
  };
  return (
    <div>
      <PageHeader title="Credit Mall lenders" subtitle="Accreditation, liquidity and compliance for every lending stall." actions={<Button onClick={()=>{setError('');setAdding(true);}}>Add lender</Button>} />
      {delivery.data?.email===false&&<Alert tone="amber">Email delivery is awaiting setup. New invitations will remain queued.</Alert>}
      {adding&&<Modal open title="Add a micro-lender" onClose={()=>{if(!working)setAdding(false);}}>
        <form className="space-y-3" onSubmit={async e=>{
          e.preventDefault();
          if(working)return;
          const values=Object.fromEntries(Array.from(new FormData(e.currentTarget)).filter(([,value])=>String(value).trim()));
          setWorking(true);setError('');
          try{const lender=await client.request<{id:string}>('POST','/lender-onboarding/invitations',values);router.push('/lenders/'+lender.id);}
          catch(cause){setError(cause instanceof Error?cause.message:'Could not add lender.');}
          finally{setWorking(false);}
        }}>
          {error&&<Alert tone="red">{error}</Alert>}
          <Field label="Registered business name"><Input name="name" required minLength={2} maxLength={120}/></Field>
          <Field label="Representative’s account email"><Input name="email" type="email" required maxLength={254}/></Field>
          <Field label="Business phone (optional)"><Input name="contactPhone" type="tel" minLength={10} maxLength={15}/></Field>
          <Field label="Company registration number (optional)"><Input name="registrationNumber" maxLength={40}/></Field>
          <Field label="NCR number (optional)"><Input name="ncrNumber" maxLength={40}/></Field>
          <Button loading={working} type="submit">Create record and queue invitation</Button>
        </form>
      </Modal>}
      <Tabs
        value={status}
        onChange={setStatus}
        options={[
          { value: '', label: 'All' },
          { value: 'SUBMITTED', label: 'Submitted' },
          { value: 'UNDER_REVIEW', label: 'Under review' },
          { value: 'ACCREDITED', label: 'Accredited' },
          { value: 'DRAFT', label: 'Draft' },
          { value: 'REJECTED', label: 'Rejected' },
          { value: 'SUSPENDED', label: 'Suspended' },
        ]}
      />
      {!lenders.data ? (
        <Loading />
      ) : (
        <Table
          rows={lenders.data}
          onRowClick={(l) => router.push(`/lenders/${l.id}`)}
          empty="No lenders"
          columns={[
            { header: 'Lender', cell: (l) => <div><div className="font-medium">{l.name}</div><div className="text-xs text-muted">{l.owner.firstName} {l.owner.lastName} · {l.contactEmail}</div></div> },
            { header: 'NCR no.', cell: (l) => l.ncrNumber ?? <span className="text-muted">—</span> },
            { header: 'Route', cell: (l) => (l.assistedAccreditation ? <Badge tone={l.accreditationFeePaid ? 'green' : 'amber'}>Assisted · {l.accreditationFeePaid ? 'fee paid' : 'fee due'}</Badge> : <Badge>Standard</Badge>) },
            { header: 'Available', align: 'right', cell: (l) => formatZAR(l.availableCents) },
            { header: 'Status', cell: (l) => <StatusBadge status={l.accreditationStatus} /> },
            { header: 'Actions', cell: (l) => <RecordActions actions={[{ label: 'Open as lender', disabled: l.accreditationStatus !== 'ACCREDITED' || l.owner.status !== 'ACTIVE', onSelect: () => void openLenderSupport(l.id) }, { label: 'Open lender record', href: `/lenders/${l.id}` }]} /> },
          ]}
        />
      )}
    </div>
  );
}
