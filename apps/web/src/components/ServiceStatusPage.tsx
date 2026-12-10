'use client';

import Link from 'next/link';
import { ArrowLeft, Wallet } from 'lucide-react';
import { Alert, Loading, useLaunchStatus } from '@xtra/ui';

const copy: Record<'billPayments' | 'voucherHub', { title: string; description: string }> = {
  billPayments: {
    title: 'Bill payments',
    description: 'Paying utility and service bills will appear here once a biller payment partner is connected.',
  },
  voucherHub: {
    title: 'Vouchers and rewards',
    description: 'Voucher purchases and redemptions will appear here when partner fulfilment is ready.',
  },
};

export function ServiceStatusPage({ feature }: { feature: 'billPayments' | 'voucherHub' }) {
  const launch = useLaunchStatus();
  const mode = launch?.[feature];
  const item = copy[feature];
  if (!mode) return <Loading />;
  if (mode === 'HIDDEN') return <main className="mx-auto max-w-xl p-5"><Link href="/app" className="text-sm font-semibold text-purple-800">Back to home</Link></main>;
  const message = mode === 'MAINTENANCE'
    ? `${item.title} is temporarily unavailable.`
    : mode === 'OFF'
      ? `${item.title} is coming soon.`
      : 'This service is not connected to a payment or fulfilment partner yet.';
  return <main className="mx-auto max-w-xl space-y-4 px-1 py-2">
    <Link href="/app" className="inline-flex items-center gap-2 text-sm font-semibold text-purple-800"><ArrowLeft size={16} /> Home</Link>
    <section className="space-y-4 rounded-3xl border border-purple-100 bg-white p-5 shadow-sm">
      <div className="grid size-12 place-items-center rounded-2xl bg-purple-100 text-purple-800"><Wallet size={24} /></div>
      <div><h1 className="text-2xl font-black text-[#21112f]">{item.title}</h1><p className="mt-1 text-sm text-slate-600">{item.description}</p></div>
      <Alert tone="amber">{message}</Alert>
      <p className="text-xs leading-relaxed text-slate-600">Your available wallet balance remains usable for supported XTRA-CASH payments. This page will open the real service when it is enabled.</p>
      <Link href="/app/wallet" className="inline-flex min-h-11 items-center rounded-xl bg-purple-800 px-4 text-sm font-bold text-white">Open wallet</Link>
    </section>
  </main>;
}
