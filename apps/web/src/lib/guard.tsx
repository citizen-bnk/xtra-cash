'use client';
import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { ServiceProfile } from '@/components/ServiceProfile';
import type { Role } from '@xtra/shared';
import { Loading, useAuth } from '@xtra/ui';
import { LenderAccountRecovery } from '@/components/LenderAccountRecovery';

/** Client-side route guard: redirects to /login when signed out, or away when the role is missing. */
export function RequireRole({ roles, children, fallback = '/app', signedOutRoute = '/login' }: { roles: Role[]; children: React.ReactNode; fallback?: string; signedOutRoute?: string }) {
  const { me, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const needsName = !['/app', '/app/profile', '/app/activity', '/app/loans', '/app/wallet', '/lender', '/affiliate', '/security'].includes(pathname);
  const allowed = !!me && roles.some((r) => me.roles.includes(r));
  const wrongLenderAccount = !!me && !allowed && pathname.startsWith('/lender') && roles.includes('LENDER');
  useEffect(() => {
    if (loading) return;
    if (!me) router.replace(`${signedOutRoute}?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
    else if (!allowed && !wrongLenderAccount) router.replace(fallback);
  }, [loading, me, allowed, wrongLenderAccount, router, fallback, signedOutRoute]);
  if (!loading && wrongLenderAccount) return <LenderAccountRecovery/>;
  if (loading || !allowed) return <Loading />;
  if (me?.profileComplete === false && needsName) return <ServiceProfile />;
  return <>{children}</>;
}
