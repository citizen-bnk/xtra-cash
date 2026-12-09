'use client';

import { useEffect } from 'react';
import type { LaunchStatus } from '@xtra/shared';
import { useApi } from './api';

export function useLaunchStatus() {
  const status = useApi(client => client.request<LaunchStatus>('GET', '/launch-status'));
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
  return status.data;
}
