'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import { ArrowRight, Download, FireExtinguisher, ShieldCheck, Snowflake } from 'lucide-react';
import { cx, Logo } from '@xtra/ui';
import { usePwa } from './pwa';

const SLIDES = [
  { icon: FireExtinguisher, title: 'Pay with XTRA-CASH', text: 'Get your wallet and card in one place.', cta: 'Get my card', href: '/register?type=CONSUMER' },
  { icon: ShieldCheck, title: 'Need a little more?', text: 'Choose an amount and see your loan options.', cta: 'Apply for a loan', href: '/personal-loan?start=amount' },
  { icon: Snowflake, title: 'Split the bill', text: 'Scan the restaurant QR and pay your share.', cta: 'Scan to pay', href: '/scanqr/' },
];

export function MobileWelcome() {
  const pwa = usePwa();
  const [slide, setSlide] = useState(0);
  const track = useRef<HTMLDivElement>(null);

  return (
    <section className="relative isolate flex min-h-[86svh] flex-col overflow-hidden bg-ink text-white md:hidden">
      <div className="absolute -right-24 -top-24 -z-20 h-80 w-80 rounded-full bg-brand-purple/50 blur-3xl" />
      <video
        className="absolute inset-0 -z-10 h-full w-full object-cover motion-reduce:hidden"
        autoPlay muted loop playsInline preload="metadata" poster="/brand/fire-poster.jpg" aria-hidden="true"
      >
        <source src="/brand/xtra-cash-wallet-burning.mp4" type="video/mp4" />
      </video>
      <div className="absolute inset-0 -z-10 bg-gradient-to-t from-ink/90 via-ink/20 to-ink/25" />

      <header className="safe-pt">
        <div className="flex items-center justify-between px-5 pt-4">
          <Logo light size={32} className="text-base" />
          <Link href="/login" className="pressable rounded-full bg-ink/55 px-4 py-2 text-sm font-semibold">Sign in</Link>
        </div>
      </header>

      <div className="flex flex-1 flex-col justify-end px-5 pb-16 pt-16">
        <h1 className="text-[clamp(2.55rem,11vw,4rem)] font-black uppercase leading-none tracking-tight drop-shadow-lg">
          Put out the fire.
        </h1>
        <div
          ref={track}
          onScroll={event => {
            const { scrollLeft, clientWidth } = event.currentTarget;
            if (clientWidth) setSlide(Math.round(scrollLeft / clientWidth));
          }}
          className="no-scrollbar -mx-5 mt-4 flex snap-x snap-mandatory overflow-x-auto"
          aria-label="Explore XTRA-CASH services"
        >
          {SLIDES.map(item => (
            <div key={item.title} className="w-full shrink-0 snap-center px-5">
              <div className="rounded-2xl border border-white/20 bg-ink/65 p-4">
                <div className="flex items-center gap-2 font-bold"><item.icon aria-hidden className="h-5 w-5 shrink-0 text-brand-orange" />{item.title}</div>
                <p className="mt-1 text-sm text-white/90">{item.text}</p>
                <Link href={item.href} className="pressable mt-3 inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand-orange px-4 text-sm font-extrabold text-ink">
                  {item.cta} <ArrowRight aria-hidden className="h-4 w-4" />
                </Link>
              </div>
            </div>
          ))}
        </div>
        <div className="mt-1 flex items-center justify-between">
          <div className="flex" aria-label="Choose a slide">
            {SLIDES.map((item, index) => (
              <button key={item.title} type="button" aria-label={item.title} aria-current={index === slide ? 'true' : undefined}
                onClick={() => track.current?.scrollTo({ left: index * track.current.clientWidth, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })}
                className="grid h-11 w-11 place-items-center rounded-full">
                <span className={cx('h-1.5 rounded-full', index === slide ? 'w-5 bg-white' : 'w-2 bg-white/55')} />
              </button>
            ))}
          </div>
          {pwa.ready && !pwa.installed && <button type="button" onClick={pwa.openInstall} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-white">
            <Download aria-hidden className="h-4 w-4" /> Install the app
          </button>}
        </div>
      </div>
    </section>
  );
}
