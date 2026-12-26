'use client';

import Link from 'next/link';
import { Banknote, ReceiptText, Sparkles } from 'lucide-react';
import { Logo } from '@xtra/ui';
import { GetAppAction, StoreBadges } from './StoreBadges';
import { useLaunchStatus } from '@xtra/ui';
import type { Campaign } from '@/lib/seasonal-home';

const actions = [
  { label: 'Get Cash', href: '/personal-loan?start=amount', icon: Banknote },
  { label: 'Pay Bills', href: '/app/pay-bills', icon: ReceiptText },
];

export function MobileWelcome({ campaign }: { campaign: Campaign }) {
  const launch = useLaunchStatus();
  return (
    <section className="relative isolate flex min-h-[86svh] flex-col overflow-hidden bg-ink text-white md:hidden">
      <div className="absolute -right-24 -top-24 -z-20 h-80 w-80 rounded-full bg-brand-purple/50 blur-3xl" />
      <video
        className="absolute inset-0 -z-10 h-full w-full object-cover motion-reduce:hidden"
        autoPlay muted loop playsInline preload="metadata" poster="/brand/fire-poster.jpg" aria-hidden="true"
      >
        <source src="/brand/xtra-cash-wallet-burning.mp4" type="video/mp4" />
      </video>
      <div className="absolute inset-0 -z-10 bg-gradient-to-t from-ink/90 via-brand-purple/40 to-ink/30" />
      {campaign.festive&&<div aria-hidden="true" className="pointer-events-none absolute right-5 top-28 text-5xl text-amber-200/80">✦ <span className="text-2xl">✧</span></div>}

      <header className="safe-pt">
        <div className="flex items-center justify-between px-5 pt-4">
          <Logo light size={32} className="text-base" />
          <Link href="/login" className="pressable rounded-full bg-ink/55 px-4 py-2 text-sm font-semibold">Sign in</Link>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-end px-5 pb-10 pt-16">
        <div className="inline-flex w-fit items-center gap-2 rounded-full border border-amber-200/40 bg-white/10 px-3 py-1 text-xs font-bold backdrop-blur"><Sparkles size={14} className="text-amber-200" />{campaign.eyebrow}</div>
        <h1 className="mt-4 max-w-lg text-[clamp(2.1rem,10vw,3.7rem)] font-black leading-[1.04] tracking-tight drop-shadow-lg">{campaign.key==='standard'?<><span className="bg-gradient-to-r from-[#ff529c] via-[#ff8c23] to-[#ffe257] bg-clip-text text-transparent">Put out the</span> <span className="text-white">fire.</span></>:<span className="bg-gradient-to-r from-[#ff529c] via-[#ff8c23] to-[#ffe257] bg-clip-text text-transparent">{campaign.title}</span>}</h1>
        <p className="mt-3 max-w-md text-sm text-white/90">{campaign.subtitle}</p>
        <div className="mt-5 grid grid-cols-2 gap-2.5" aria-label="Quick actions">
          {actions.filter(action=>action.label!=='Pay Bills'||launch?.billPayments==='LIVE').map(({ label, href, icon: Icon }) => (
            <Link key={label} href={href} className="pressable flex min-h-[4.25rem] items-center justify-center gap-1.5 rounded-2xl bg-brand-orange px-2 py-3 text-center text-sm font-extrabold text-ink shadow-lg">
              <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />{label}
            </Link>
          ))}
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-3">
          <GetAppAction />
          <StoreBadges />
        </div>
      </div>
    </section>
  );
}
