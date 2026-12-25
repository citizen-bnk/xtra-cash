import type { LaunchFeature, LaunchStatus } from '@xtra/shared';
import { useApi } from './auth';

export function useLiveFeature(feature: LaunchFeature) {
  const { data } = useApi(c => c.request<LaunchStatus>('GET', '/launch-status'));
  // New payment features remain unavailable until the launch service confirms they are live.
  return data?.[feature] === 'LIVE';
}
