import { Redirect } from 'expo-router';
import { useAuth } from '../src/auth';
import { Loading } from '../src/ui';

export default function Index() {
  const { me, loading } = useAuth();
  if (loading) return <Loading />;
  if (!me) return <Redirect href="/(auth)/welcome" />;
  return <Redirect href={me.profileComplete ? '/(tabs)' : '/(auth)/complete-profile'} />;
}
