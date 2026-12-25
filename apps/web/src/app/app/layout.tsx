'use client';
import { InboxReminder } from '@/components/InboxReminder';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { RequireRole } from '@/lib/guard';
import { MarketingLocationObserver } from '@/components/MarketingLocationObserver';
import { CustomerBottomNav } from '@/components/CustomerBottomNav';
import { CustomerHeader } from '@/components/CustomerHeader';
import { UsageTracker, useLaunchStatus } from '@xtra/ui';
import type { LaunchFeature } from '@xtra/shared';

function featureForPath(pathname: string): LaunchFeature | undefined {
  if (pathname === '/app/loans' || pathname.startsWith('/app/loans/') || pathname === '/app/personal-loan') return 'personalLoans';
  if (pathname === '/app/guarantees' || pathname.startsWith('/app/guarantees/')) return 'guarantees';
  if (pathname === '/app/bnpl' || pathname.startsWith('/app/bnpl/')) return 'bnplPurchases';
  if (pathname === '/app/nearby' || pathname.startsWith('/app/nearby/')) return 'nearbyStores';
  if (pathname === '/app/vouchers' || pathname.startsWith('/app/vouchers/')) return 'voucherHub';
  if (pathname === '/app/pay-bills' || pathname.startsWith('/app/pay-bills/')) return 'billPayments';
  if (pathname === '/app/card' || pathname.startsWith('/app/card/')) return 'cardPayments';
  if (pathname === '/app/activity' || pathname.startsWith('/app/activity/')) return 'accountActivity';
  if (pathname === '/app/receipts' || pathname.startsWith('/app/receipts/')) return 'restaurantBills';
  if (pathname === '/app/wallet/send' || pathname === '/app/wallet/scan') return 'walletTransfers';
  return undefined;
}

function FeatureRouteBoundary({ feature, children }: { feature?: LaunchFeature; children: React.ReactNode }) {
  const status = useLaunchStatus();
  if (!feature || status?.[feature] === 'LIVE' || !status) return <>{children}</>;
  const mode = status[feature];
  return <section className="mx-auto mt-10 max-w-md rounded-3xl border border-[#e8d9f3] bg-white p-6 text-center shadow-sm">
    <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-[#f3e7f8] text-[#7100ad]">···</span>
    <h1 className="mt-3 text-lg font-black text-[#32144e]">{mode === 'MAINTENANCE' ? 'Temporarily unavailable' : mode === 'HIDDEN' ? 'Not available' : 'Coming soon'}</h1>
    <p className="mt-1 text-sm text-muted">This service is not available right now.</p>
    <Link href="/app" className="mt-4 inline-flex min-h-10 items-center justify-center rounded-full bg-[#5c2394] px-5 text-sm font-bold text-white">Back to home</Link>
  </section>;
}

export default function ConsumerLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const immersiveHome = pathname === '/app';
  const immersiveProfile = pathname === '/app/profile';
  const immersiveAssistant = pathname === '/app/assistant';

  return (
    <RequireRole roles={['CONSUMER', 'AFFILIATE', 'LENDER', 'ADMIN', 'SUPER_ADMIN']} signedOutRoute={pathname.startsWith("/app/applications/") || ["/app/partner-inbox", "/app/pay", "/app/wallet", "/app/pay-bills"].includes(pathname) ? "/login" : "/onboarding"}>
      <InboxReminder />
      <MarketingLocationObserver />
      <UsageTracker area="CUSTOMER" screen={`app.${pathname.split('/').filter(Boolean)[1] ?? 'home'}`} />
      <div className={`xc-app-theme xc-customer-app min-h-[100dvh] ${immersiveAssistant ? '' : 'pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))]'} ${immersiveHome || immersiveAssistant ? '' : 'bg-[#f5f0fa]'}`}>
        {!immersiveHome && !immersiveProfile && !immersiveAssistant && <CustomerHeader />}
        <main key={pathname} className={immersiveAssistant ? 'h-[100dvh]' : immersiveHome ? 'min-h-[100dvh]' : immersiveProfile ? 'min-h-[calc(100dvh-5rem)] animate-fade-in' : 'xc-customer-surface mx-auto min-h-[calc(100dvh-8rem)] max-w-5xl px-4 py-5 animate-fade-in sm:px-5 lg:py-6'}>
          <FeatureRouteBoundary feature={featureForPath(pathname)}>{children}</FeatureRouteBoundary>
        </main>
        {!immersiveHome && !immersiveAssistant && <CustomerBottomNav />}
      </div>
    </RequireRole>
  );
}

