'use client';

import { useEffect } from 'react';
import type { LaunchStatus } from '@xtra/shared';
import { useApi, useAuth } from './api';

export function useLaunchStatus() {
  const status = useApi(client => client.request<LaunchStatus>('GET', '/launch-status'));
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
  if (me?.roles.includes('SUPER_ADMIN') && status.data) {
    return Object.fromEntries(Object.keys(status.data).map(key => [key, 'LIVE'])) as LaunchStatus;
  }
  return status.data;
}
