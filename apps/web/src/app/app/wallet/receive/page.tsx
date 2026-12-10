'use client';

import { useMemo } from 'react';
import { Copy, Share2, Wallet } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { Alert, Button, Card, Loading, useApi, useLaunchStatus } from '@xtra/ui';
import { WEB_URL } from '@/lib/config';

export default function ReceiveWalletPaymentPage() {
  const account = useApi(c => c.request<{ walletAccountNumber: string; displayName: string }>('GET', '/me/wallet/account'));
  const launch = useLaunchStatus();
  const link = useMemo(() => account.data ? `${WEB_URL}/app/wallet/send?recipient=${encodeURIComponent(account.data.walletAccountNumber)}` : '', [account.data]);

  async function share() {
    if (!link) return;
    if (navigator.share) await navigator.share({ title: 'Pay my XTRA-CASH wallet', url: link });
    else await navigator.clipboard.writeText(link);
  }

  return <section className="mx-auto w-full max-w-xl space-y-4 pb-6">
    <header><p className="text-xs font-bold uppercase tracking-[.17em] text-[#7d32a3]">Receive money</p><h1 className="text-2xl font-black text-[#1b1030]">Your wallet QR</h1></header>
    {account.loading && !account.data && <Loading />}
    {account.error && <Alert tone="red">{account.error}</Alert>}
    {account.data && <Card className="space-y-4 text-center">
      <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-[#f3e7f8] text-[#7100ad]"><Wallet size={23} aria-hidden /></div>
      <div><h2 className="text-lg font-bold">{account.data.displayName}</h2><p className="mt-1 text-xs text-muted">Wallet account number</p><p className="font-mono text-lg font-black tracking-wider text-[#7100ad]">{account.data.walletAccountNumber}</p></div>
      <div className="mx-auto w-fit rounded-2xl border border-[#e8d9f3] bg-white p-4"><QRCodeSVG value={link} size={224} level="M" title={`XTRA-CASH wallet QR for ${account.data.displayName}`} /></div>
      <p className="text-sm text-muted">{launch?.walletTransfers === 'LIVE' ? 'A payer scans this QR, enters an amount and confirms. The payment arrives in your available wallet balance immediately.' : 'Your wallet QR is ready. QR payments will work once XTRA-CASH activates wallet transfers.'}</p>
      <div className="grid grid-cols-2 gap-2"><Button variant="secondary" onClick={() => void navigator.clipboard.writeText(account.data!.walletAccountNumber)}><Copy size={16} aria-hidden /> Copy number</Button><Button onClick={() => void share()}><Share2 size={16} aria-hidden /> Share QR link</Button></div>
    </Card>}
    <p className="text-center text-xs text-muted">Only confirmed available wallet funds can be sent. Pending deposits and lender offers are not transferable.</p>
  </section>;
}
