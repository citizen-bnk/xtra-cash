'use client';
import { useEffect } from 'react';
import { useAuth } from './api';

/** Records only a coarse screen key after sign-in; never sends a full URL or page content. */
export function UsageTracker({ area, screen }: { area: 'CUSTOMER' | 'LENDER' | 'AFFILIATE' | 'ADMIN' | 'SUPER_ADMIN'; screen: string }) {
  const { client, me, loading } = useAuth();
  useEffect(() => {
    if (loading || !me) return;
    void client.request('POST', '/analytics/screen', { area, screen }).catch(() => undefined);
  }, [area, client, loading, me?.id, screen]);
  return null;
}

