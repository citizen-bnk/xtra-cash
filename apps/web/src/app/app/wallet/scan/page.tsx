'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ScanLine } from 'lucide-react';
import { useState } from 'react';
import { Alert, Button } from '@xtra/ui';
import RestaurantQrScanner from '@/app/scanqr/RestaurantQrScanner';
import { WEB_URL } from '@/lib/config';
import '@/app/scanqr/scan.css';

export default function WalletQrScanPage() {
  const router = useRouter();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  function scanned(raw: string) {
    try {
      const url = new URL(raw, WEB_URL);
      if (url.origin !== WEB_URL || url.pathname.replace(/\/$/, '') !== '/app/wallet/send') throw new Error();
      const recipient = url.searchParams.get('recipient');
      if (!recipient || !/^XCW[A-F0-9]{12}$/i.test(recipient)) throw new Error();
      router.replace(`/app/wallet/send?recipient=${encodeURIComponent(recipient.toUpperCase())}`);
    } catch {
      if (/^XCW[A-F0-9]{12}$/i.test(raw.trim())) router.replace(`/app/wallet/send?recipient=${encodeURIComponent(raw.trim().toUpperCase())}`);
      else setError('This is not an XTRA-CASH wallet QR. Ask the receiver to open their wallet QR.');
    }
  }
  return <section className="mx-auto w-full max-w-xl space-y-4 pb-6">
    <header className="flex items-center gap-3"><Link href="/app/pay" className="grid h-10 w-10 place-items-center rounded-full bg-white text-[#7100ad] shadow-sm" aria-label="Back to Pay"><ArrowLeft size={20} /></Link><div><p className="text-xs font-bold uppercase tracking-[.17em] text-[#7d32a3]">Wallet payment</p><h1 className="text-2xl font-black text-[#1b1030]">Scan to pay</h1></div></header>
    <div className="rounded-3xl border border-[#e8d9f3] bg-white p-4 shadow-sm"><div className="mb-3 flex items-center gap-2 text-sm text-muted"><ScanLine size={18} className="text-[#7100ad]" /> Scan a receiver’s XTRA-CASH wallet QR</div><RestaurantQrScanner key={attempt} label="XTRA-CASH wallet QR scanner" photoLabel="Choose QR photo" onScan={scanned} onCancel={() => router.back()} />{error && <><Alert tone="red">{error}</Alert><Button className="w-full" onClick={() => { setError(''); setAttempt(value => value + 1); }}>Scan again</Button></>}</div>
    <Button variant="secondary" className="w-full" onClick={() => router.push('/app/wallet/send')}>Enter mobile, email or wallet number</Button>
  </section>;
}
