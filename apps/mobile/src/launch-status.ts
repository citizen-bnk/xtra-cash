import { useEffect } from 'react';
import { AppState } from 'react-native';
import { effectiveLaunchStatus, personalLoanIntake } from '@xtra/shared';
import { useApi, useAuth } from './auth';

/** Recheck the API in the foreground; the server is still the final authority. */
export function useNativeLoanIntake() {
  const { me } = useAuth();
  const status = useApi(client => client.launchStatus(), [me?.id]);
  const { reload } = status;
  useEffect(() => {
    const timer = setInterval(() => { if (AppState.currentState === 'active') void reload(); }, 30_000);
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') void reload(); });
    return () => { clearInterval(timer); subscription.remove(); };
  }, [reload]);
  return { ...personalLoanIntake(effectiveLaunchStatus(status.error ? undefined : status.data, me?.roles)?.personalLoans), reload };
}
