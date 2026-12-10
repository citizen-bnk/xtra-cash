'use client';
import { useState } from 'react';
import { Alert, Button, Modal } from './components';
import { RecordActions } from './record-actions';
import { useAction, useClient, useToast } from './api';

export function WalletCollectionAction({ loanId, onCollected }: { loanId: string; onCollected: () => void }) {
  const [open, setOpen] = useState(false);
  const client = useClient();
  const toast = useToast();
  const collect = useAction(async () => {
    const result = await client.request<{ attempted: number }>('POST', '/wallet-recovery/loans/' + loanId + '/collect', { confirmed: true });
    toast(result.attempted ? 'Authorised wallet collection checked' : 'No authorised overdue wallet payment was available');
    setOpen(false);
    onCollected();
  });
  return <>
    <RecordActions label="Collection actions" actions={[{ label: 'Collect authorised wallet repayment', onSelect: () => setOpen(true) }]} />
    {open && <Modal open title="Collect wallet repayment" onClose={() => { if (!collect.loading) setOpen(false); }}>
      <div className="space-y-3">
        <p className="text-sm">Collect overdue instalments covered by the borrower’s active wallet authorisation and recorded notice, up to the available wallet balance.</p>
        {collect.error && <Alert tone="red">{collect.error}</Alert>}
        <Button loading={collect.loading} onClick={() => collect.run()}>Confirm collection</Button>
      </div>
    </Modal>}
  </>;
}
