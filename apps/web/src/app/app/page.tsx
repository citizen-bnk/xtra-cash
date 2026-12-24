'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, Banknote, ChevronRight, CreditCard, Gift, HandCoins, MapPin, Mic, ReceiptText, ShoppingCart, Sparkles, UserRound, Wallet } from 'lucide-react';
import { formatZAR, personalLoanIntake, type LaunchFeature } from '@xtra/shared';
import { Alert, Button, Modal, useApi, useAuth, useLaunchStatus } from '@xtra/ui';
import { PAY_EVENT } from '@/lib/pay-event';
import { CustomerBottomNav } from '@/components/CustomerBottomNav';
import { CustomerHeader } from '@/components/CustomerHeader';

import { RoleHome } from '@/components/RoleWorkspace';
import { SpendingPowerBreakdown } from '@/components/SpendingPowerBreakdown';
import { GetXtraCash } from '@/components/GetXtraCash';

export default function ConsumerHome() {
  const { me } = useAuth();
  const hasCustomerAccess = me?.roles.includes('CONSUMER') ?? false;
  const balance = useApi(c => hasCustomerAccess ? c.consumer.balance() : Promise.resolve(undefined), [hasCustomerAccess]);
  const launch = useLaunchStatus();
  const [notice, setNotice] = useState('');
  const router = useRouter();
  const b = balance.data;
  const name = me?.firstName?.trim() || 'there';
  const initials = `${me?.firstName?.[0] ?? 'X'}${me?.lastName?.[0] ?? ''}`.toUpperCase();

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('pay') === '1') {
      router.replace('/app/pay');
    }
    const onPay = () => router.push('/app/pay');
    window.addEventListener(PAY_EVENT, onPay);
    return () => window.removeEventListener(PAY_EVENT, onPay);
  }, [router]);
  const unavailable = (label: string) => setNotice(`${label} is not available yet. You can use your personal-loan, wallet, card and transaction features here.`);
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('assistant') === '1') {
      router.replace('/app/assistant');
    }
  }, [router]);

  const shortcuts: { label: string; icon: typeof HandCoins; href: string; feature?: LaunchFeature }[] = [
    { label: 'My Loans', icon: HandCoins, href: '/app/loans' },
    { label: 'BNPL Shop Now', icon: ShoppingCart, href: '/app/bnpl', feature: 'bnplPurchases' },
    { label: 'Pay Bills', icon: ReceiptText, href: '/app/pay-bills', feature: 'billPayments' },
    { label: 'Vouchers & Rewards', icon: Gift, href: '/app/vouchers', feature: 'voucherHub' },
    { label: 'Nearby Offers', icon: MapPin, href: '/app/nearby', feature: 'nearbyStores' },
    { label: 'My Card', icon: CreditCard, href: '/app/card', feature: 'cardPayments' },
    { label: 'Transactions', icon: ArrowRight, href: '/app/activity', feature: 'accountActivity' },
    { label: 'Profile', icon: UserRound, href: '/app/profile' },
  ];
  const featureMode = (feature?: LaunchFeature) => feature ? launch?.[feature] ?? (feature === 'billPayments' || feature === 'voucherHub' ? 'OFF' : 'LIVE') : 'LIVE';
  const featureVisible = (feature?: LaunchFeature) => featureMode(feature) !== 'HIDDEN';

  return <div className="xc-app-theme relative min-h-[100dvh] overflow-clip bg-[#1b1030] text-white">
    <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_15%_8%,rgba(166,23,211,.65),transparent_36%),radial-gradient(ellipse_at_95%_70%,rgba(217,31,99,.55),transparent_35%),linear-gradient(165deg,#1b1030_0%,#5c2394_44%,#d91f63_78%,#fb9320_115%)]" />
    <div aria-hidden className="pointer-events-none absolute -right-20 top-56 h-72 w-72 rounded-full bg-fuchsia-500/30 blur-3xl" />
    <div aria-hidden className="pointer-events-none absolute -left-32 bottom-24 h-80 w-80 rounded-full bg-orange-500/20 blur-3xl" />

    <div className="sticky top-0 z-30 bg-[#510079]/95 backdrop-blur">
      <CustomerHeader />
      <section className="mx-auto w-full max-w-[520px] px-4 py-3" aria-label="Account overview">
        <div className="flex items-center gap-3"><div className="grid h-[50px] w-[50px] shrink-0 place-items-center rounded-full border-[3px] border-white bg-gradient-to-br from-orange-300 via-pink-400 to-purple-700 text-lg font-black text-white shadow-[0_0_18px_rgba(255,95,222,.65)]">{initials}</div><div className="min-w-0 flex-1"><h1 className="truncate text-xl font-black leading-tight">Hi {name} <span aria-hidden>👋</span></h1></div></div>
        {hasCustomerAccess && <div className="mt-2 flex items-stretch gap-2"><SpendingPowerBreakdown balance={b} className="min-w-0 flex-1 rounded-2xl border border-white/70 bg-white/95 px-2.5 py-2 text-ink shadow-lg shadow-purple-950/25"><span className="flex h-full items-center gap-2"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#f1e3fa] text-[#7100ad]"><Wallet size={17} strokeWidth={2.4} aria-hidden /></span><span className="min-w-0 flex-1"><span className="block text-[10px] font-semibold leading-tight text-[#7100ad]">Spending power</span><strong className="block truncate text-[15px] font-black leading-tight">{b ? formatZAR(b.balanceCents ?? b.xtraBalanceCents + (b.pendingWalletCents ?? 0)) : '…'}</strong><span className="mt-0.5 block truncate text-[10px] leading-tight text-muted">Available: <strong className="font-extrabold">{b ? formatZAR(b.xtraBalanceCents) : '…'}</strong></span></span>{b && (b.pendingWalletCents ?? 0) > 0 && <ChevronRight size={15} className="shrink-0 text-[#7100ad]" aria-hidden />}</span></SpendingPowerBreakdown>{personalLoanIntake(launch?.personalLoans).available && <GetXtraCash onRefreshOffers={async () => { if (!b?.offers.some(offer => (offer.spendableCents ?? 0) > 0)) await balance.reload(); }} onApply={({ amountCents, repaymentDays }) => router.push(`/app/loans?start=apply&amountCents=${amountCents}${repaymentDays ? `&repaymentDays=${repaymentDays}` : ''}`)} />}</div>}
      </section>
    </div>
    <div className="relative mx-auto min-h-[100dvh] w-full max-w-[520px] px-4 pb-[calc(7.25rem+env(safe-area-inset-bottom,0px))] pt-2">



      {me && <RoleHome key={me.id} roles={me.roles} />}

      {featureVisible('customerAssistant') && (featureMode('customerAssistant') === 'LIVE' ? <Link href="/app/assistant" className="group mt-3 flex min-h-12 w-full items-center gap-3 rounded-full border-2 border-white bg-gradient-to-r from-[#ecd8f8] via-white to-[#fbe7ee] px-4 py-2 text-left text-[#1b1030] shadow-[0_0_12px_#a617d3,0_0_30px_rgba(217,31,99,.5)] transition active:scale-[.99]">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-violet-600 to-fuchsia-600 text-white"><Sparkles className="h-5 w-5" /></span><span className="min-w-0 flex-1 truncate text-xl font-bold">Ask XTRA-CASH…</span><Mic className="h-6 w-6 shrink-0 text-[#5c2394]" />
      </Link> : <button type="button" onClick={() => unavailable('XTRA-CASH Assistant is coming soon')} className="group mt-5 flex w-full items-center gap-3 rounded-full border-[3px] border-white bg-gradient-to-r from-[#ecd8f8] via-white to-[#fbe7ee] px-4 py-3 text-left text-[#1b1030] shadow-[0_0_12px_#a617d3,0_0_30px_rgba(217,31,99,.5)]"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-violet-600 to-fuchsia-600 text-white"><Sparkles className="h-5 w-5" /></span><span className="min-w-0 flex-1 truncate text-xl font-bold">Ask XTRA-CASH…</span><span className="text-xs font-bold text-[#7100ad]">Coming soon</span></button>)}

      {hasCustomerAccess && <section className="mt-4 grid grid-cols-4 gap-2" aria-label="XTRA-CASH services">
        {shortcuts.filter(item => featureVisible(item.feature)).map(item => {
          const content = <><span className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-[#f3e7f8] to-white text-[#a617d3]"><item.icon className="h-6 w-6" /></span><span className="max-w-full text-center text-[11px] font-bold leading-tight text-ink">{item.label}</span></>;
          if (featureMode(item.feature) !== 'LIVE') return <button key={item.label} type="button" onClick={() => unavailable('Coming soon: ' + item.label)} className="relative flex min-h-[92px] min-w-0 flex-col items-center justify-center gap-1.5 rounded-2xl border border-amber-200 bg-white/95 px-1.5 py-2 text-ink shadow-md shadow-purple-950/20"><span className="absolute right-1 top-1 rounded-full bg-amber-100 px-1.5 py-0.5 text-[8px] font-bold text-amber-900">Soon</span>{content}</button>;
          return item.href ? <Link key={item.label} href={item.href} className="flex min-h-[92px] min-w-0 flex-col items-center justify-center gap-1.5 rounded-2xl border border-white/70 bg-white/95 px-1.5 py-2 text-ink shadow-md shadow-purple-950/20 transition hover:-translate-y-0.5">{content}</Link> : <button key={item.label} type="button" onClick={() => unavailable(item.label)} className="flex min-h-[92px] min-w-0 flex-col items-center justify-center gap-1.5 rounded-2xl border border-white/70 bg-white/95 px-1.5 py-2 text-ink shadow-md shadow-purple-950/20 transition hover:-translate-y-0.5">{content}</button>;
        })}
      </section>}
    </div>

    <CustomerBottomNav />

    <Modal open={!!notice} title="Service update" onClose={() => setNotice('')}><Alert tone="amber">{notice}</Alert><Button className="mt-4 w-full" onClick={() => setNotice('')}>Got it</Button></Modal>
  </div>;
}
