'use client';

import { useEffect } from 'react';
import { effectiveLaunchStatus } from '@xtra/shared';
import { useApi, useAuth } from './api';

export function useLaunchStatus({ requireFresh = false }: { requireFresh?: boolean } = {}) {
  const status = useApi(client => client.launchStatus());
  const { me } = useAuth();
  const { reload } = status;
  useEffect(() => {
    const refresh = () => { if (!document.hidden) void reload(); };
    document.addEventListener('visibilitychange', refresh);
    const timer = window.setInterval(refresh, 30_000);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.clearInterval(timer);
    };
  }, [reload]);
  return effectiveLaunchStatus(requireFresh && status.error ? undefined : status.data, me?.roles);
}
