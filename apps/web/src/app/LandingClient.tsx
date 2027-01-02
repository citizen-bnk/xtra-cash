'use client';
import Link from 'next/link';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, Banknote, Facebook, FireExtinguisher, Flame, Instagram, Linkedin, ReceiptText, ShieldCheck, Siren, Snowflake, Sparkles, Store, Users } from 'lucide-react';
import { Button, Logo, useAuth, useLaunchStatus } from '@xtra/ui';
import { homeFor } from '@/lib/config';
import { MobileWelcome } from '@/components/MobileWelcome';
import { GetAppAction, StoreBadges } from '@/components/StoreBadges';
import { usePwa } from '@/components/pwa';
import type { Campaign } from '@/lib/seasonal-home';
import { useSeasonalCampaign } from '@/lib/use-seasonal-campaign';

/** The four beats of the "Put out the fire" story (docs/MESSAGING.md). */
const BEATS = [
  { icon: Flame, title: 'The spark', line: 'It starts with one bill.', text: 'Short at the till, school fees due, taxi fare gone, the fridge breaks. Money trouble spreads fast.' },
  { icon: FireExtinguisher, title: 'Put it out', line: 'Find a way forward.', text: 'Explore cash options from lenders who match your profile, and tell us which bills you need to pay.' },
  { icon: ShieldCheck, title: 'Cool down', line: 'No smoke. No hidden fees.', text: 'See the full cost before you pay. Fixed installments over 1–24 months, and settle early any time with no penalty.' },
  { icon: Snowflake, title: 'Fireproof', line: 'Stay cool. Stay in control.', text: 'We only present credit you can afford. Keep track of your wallet, applications and biller requests.' },
];

export default function Landing({ initialCampaign }: { initialCampaign: Campaign }) {
  const { me, loading } = useAuth();
  const router = useRouter();
  const pwa = usePwa();
  const campaign = useSeasonalCampaign(initialCampaign);
  const launch = useLaunchStatus();
  useEffect(() => {
    if (me) router.replace(homeFor(me));
    // Opened from the home-screen icon: go straight into the app (sign-in if needed).
    else if (!loading && pwa.ready && pwa.installed) router.replace('/onboarding');
  }, [me, loading, pwa.ready, pwa.installed, router]);

  return (
    <div className="overflow-x-clip bg-white">
      {/* Phones get an app-style welcome with an install button; tablets and computers get the website hero. */}
      <MobileWelcome campaign={campaign} />
      <section className="relative isolate hidden min-h-[88svh] flex-col overflow-hidden bg-ink text-white md:flex">
        {/* Fallback glow shows if the video is missing, still loading or reduced motion is on. */}
        <div className="absolute -right-24 -top-24 -z-20 h-96 w-96 rounded-full bg-brand-purple/50 blur-3xl" />
        <div className="absolute -bottom-32 left-1/4 -z-20 h-96 w-96 rounded-full bg-brand-orange/30 blur-3xl" />
        <video
          className="absolute inset-0 -z-10 h-full w-full object-cover motion-reduce:hidden"
          autoPlay
          muted
          loop
          playsInline
          preload="metadata"
          poster="/brand/fire-poster.jpg"
          aria-hidden="true"
        >
          <source src="/brand/xtra-cash-wallet-burning.mp4" type="video/mp4" />
        </video>
        <div className="absolute inset-0 -z-10 bg-gradient-to-t from-ink/75 via-ink/35 to-ink/20" />
        {campaign.festive&&<div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(circle_at_78%_24%,rgba(251,211,92,.28),transparent_20%),radial-gradient(circle_at_18%_75%,rgba(255,121,170,.25),transparent_26%)]" />}
        {campaign.festive&&<div aria-hidden="true" className="pointer-events-none absolute right-[9%] top-[22%] rotate-12 text-7xl text-amber-200/80 drop-shadow-[0_0_24px_rgba(255,221,140,.7)]">✦ <span className="text-3xl">✧</span></div>}

        <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 py-5 sm:px-6">
          <Logo light size={36} className="text-base sm:text-lg" />
          <nav className="flex shrink-0 items-center gap-1 sm:gap-2">
            <Link href="/login" className="whitespace-nowrap px-2 text-sm font-semibold text-white hover:underline sm:px-3">
              Sign in
            </Link>
            <Link href="/register">
              <Button size="sm" variant="accent" className="whitespace-nowrap">Get started</Button>
            </Link>
          </nav>
        </header>

        <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-end px-4 pb-16 pt-24 sm:px-6 md:justify-center md:pb-40">
          <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-amber-200/40 bg-white/10 px-3 py-1 text-xs font-bold backdrop-blur">
            <Sparkles className="h-3.5 w-3.5 text-amber-200" /> {campaign.eyebrow}
          </span>
          <h1 className="mt-5 max-w-4xl text-5xl font-bold leading-[0.98] drop-shadow-lg sm:text-7xl">
            {campaign.key==='standard'?<><span className="bg-gradient-to-r from-[#ff529c] via-[#ff8c23] to-[#ffe257] bg-clip-text text-transparent">Put out the</span> <span className="text-white">fire.</span></>:<span className="bg-gradient-to-r from-[#ff529c] via-[#ff8c23] to-[#ffe257] bg-clip-text text-transparent">{campaign.title}</span>}
          </h1>
          <p className="mt-5 max-w-xl text-lg text-white/80 sm:text-xl">
            {campaign.subtitle}
          </p>
          <div className="mt-8 flex flex-wrap gap-3" aria-label="Quick actions">
            <Link href="/personal-loan?start=amount"><Button size="lg" variant="accent"><Banknote className="h-4 w-4" />Get Cash</Button></Link>
            {launch?.billPayments==='LIVE'&&<Link href="/app/pay-bills"><Button size="lg" variant="accent"><ReceiptText className="h-4 w-4" />Pay Bills</Button></Link>}
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <GetAppAction />
            <StoreBadges />
          </div>
          <p className="mt-5 max-w-xl text-xs text-white/60">
            <Link href="/personal-loan?start=identity" className="mb-2 block font-semibold text-white underline">Start with your ID or passport instead →</Link>
            Affordability-checked. You see the full cost before you pay. Credit from NCR-registered lenders.
          </p>
        </div>
      </section>

      <section className="relative z-10 mx-auto grid max-w-6xl items-start gap-8 px-4 pb-16 sm:px-6 md:grid-cols-2 md:gap-10 md:pb-24">
        <div className="order-2 md:order-1 md:pt-14">
          <h2 className="text-3xl font-bold sm:text-4xl">{campaign.sectionTitle}</h2>
          <p className="mt-4 max-w-md text-lg text-muted">
            {campaign.sectionSubtitle}
          </p>
          <Link href="/app/pay-bills" className="mt-6 inline-block">
            <Button size="lg">
              Find your biller <ArrowRight className="h-4 w-4" />
            </Button>
          </Link>
        </div>
        <div className="relative isolate order-1 mx-auto -mt-10 w-full max-w-sm md:order-2 md:-mt-20">
          <div className="absolute -inset-4 -z-10 rounded-[3rem] bg-gradient-to-br from-brand/25 to-brand-orange/25 blur-2xl sm:-inset-8" />
          <div className="rounded-[2rem] bg-gradient-to-br from-[#5c2394] via-[#a617d3] to-[#d91f63] p-6 text-white shadow-xl"><div className="flex items-center gap-3"><span className="grid size-12 place-items-center rounded-2xl bg-white/20"><ReceiptText size={27}/></span><div><b className="block text-xl">Pay Bills</b><span className="text-sm text-white/80">Your biller request, in one place</span></div></div><div className="mt-6 space-y-3 rounded-2xl bg-white/95 p-4 text-[#32144e]"><p className="text-sm font-bold">Name your biller</p><p className="text-xs text-muted">Check search results and add the reference on your invoice.</p><div className="rounded-xl bg-[#f3e7f8] px-3 py-2 text-xs font-semibold">Track research → Partner contact → Payment ready</div></div></div>
          <div className="relative z-10 -mt-3 ml-6 rounded-2xl border border-line bg-white p-4 shadow-xl sm:ml-10">
            <div className="text-sm font-bold text-[#32144e]">Clear updates at every stage</div>
            <p className="mt-1 text-xs text-muted">We aim to start outreach within 24 hours. We confirm the bill and payment connection before taking funds.</p>
          </div>
        </div>
      </section>

      <section id="how-it-works" className="scroll-mt-4 bg-surface py-16 md:py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <h2 className="text-2xl font-bold">How XTRA-CASH puts out the fire</h2>
          <ol className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {BEATS.map((s, i) => (
              <li key={s.title} className="rounded-2xl bg-white p-6">
                <div className="flex items-center gap-2">
                  <s.icon className="h-6 w-6 text-brand-purple" />
                  <span className="text-xs font-bold uppercase tracking-wider text-muted">Step {i + 1}</span>
                </div>
                <div className="mt-3 font-bold">{s.title}</div>
                <div className="text-sm font-semibold text-brand">{s.line}</div>
                <p className="mt-2 text-sm text-muted">{s.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="mx-auto grid max-w-6xl gap-4 px-4 py-16 sm:px-6 md:grid-cols-2">
        <div className="rounded-3xl bg-ink p-8 text-white">
          <Siren className="h-7 w-7 text-brand-orange" />
          <h3 className="mt-4 text-2xl font-bold">Join the fire brigade</h3>
          <p className="mt-2 text-white/70">
            Registered South African micro-lenders can explore our software for digital loan applications, lender onboarding, lending criteria and loan book management.
          </p>
          <Link href="/lender-software" className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-full border border-white/30 bg-white/10 px-4 py-2 text-sm font-bold text-white hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">Explore lender software <ArrowRight aria-hidden="true" className="h-4 w-4"/></Link>
          <p className="mt-3 text-xs text-white/70">Lender access is by invitation.</p>
        </div>
        <div className="rounded-3xl bg-brand-purple p-8 text-white">
          <Users className="h-7 w-7" />
          <h3 className="mt-4 text-2xl font-bold">Become a fire marshal</h3>
          <p className="mt-2 text-white/85">
            Help your community put out money fires. Onboard shoppers, traders, merchants and lenders, and earn commission when they activate and use XTRA-CASH.
          </p>
          <p className="mt-6 inline-flex rounded-full border border-white/30 bg-white/10 px-4 py-2 text-sm font-bold text-white">Affiliate access is by invitation</p>
        </div>
      </section>

      <footer className="border-t border-line">
        <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
          <nav aria-label="XTRA-CASH services" className="mb-5 flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold text-brand-purple">
            <Link href="/lender-software" className="underline">Loan management software for lenders</Link>
            <Link href="/team/login" className="underline">XTRA Payday employee workspace</Link>
            <Link href="/xtra-api" className="underline">XTRA-API developer platform</Link>
            <Link href="/media" className="underline">Media & brand resources</Link>
            <Link href="/contact" className="underline">Contact XTRA-CASH</Link>
          </nav>
          <nav aria-label="XTRA-CASH social media" className="mb-5 flex flex-wrap items-center gap-2">
            <span className="w-full text-sm font-semibold text-muted sm:w-auto sm:mr-2">Follow XTRA-CASH</span>
            {[
              { label: 'Facebook', href: 'https://www.facebook.com/xtracashza', icon: Facebook },
              { label: 'LinkedIn', href: 'https://www.linkedin.com/company/xtra-cash/', icon: Linkedin },
              { label: 'Instagram', href: 'https://www.instagram.com/xtracash123/', icon: Instagram },
            ].map(({ label, href, icon: Icon }) => (
              <a key={label} href={href} target="_blank" rel="noopener noreferrer"
                aria-label={`XTRA-CASH on ${label} (opens in a new tab)`}
                className="inline-flex min-h-11 items-center gap-2 rounded-full border border-line px-3 py-2 text-sm font-semibold text-brand-purple transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-purple">
                <Icon aria-hidden="true" className="h-4 w-4 shrink-0" /> {label}
              </a>
            ))}
          </nav>
          <div className="font-display text-lg font-bold">
            XTRA-CASH. <span className="text-brand-purple">Put out the fire.</span>
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-4 text-xs text-muted">
            <div className="flex items-center gap-2">
              <Store className="h-4 w-4" /> XTRA-CASH (Pty) Ltd. Credit is provided by independent, NCR-registered credit providers.
            </div>
            <div>Responsible lending · POPIA compliant · © {new Date().getFullYear()}</div>
          </div>
          <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted">
            <a className="underline" href="mailto:support@xtra-cash.com">support@xtra-cash.com</a>
            <a className="underline" href="mailto:partners@xtra-cash.com">partners@xtra-cash.com</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
