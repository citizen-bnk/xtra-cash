import { useState } from 'react';
import { Redirect, router } from 'expo-router';
import { useAuth, errorMessage } from '../../src/auth';
import { Button, ErrorText, Field, H1, Screen } from '../../src/ui';

export default function CompleteProfile() {
  const { client, me, loading, refreshMe } = useAuth();
  const [firstName, setFirstName] = useState(me?.firstName ?? '');
  const [lastName, setLastName] = useState(me?.lastName ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (loading && !me) return null;
  if (!me) return <Redirect href="/(auth)/login" />;

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await client.request('PUT', '/auth/passwordless/profile', { firstName: firstName.trim(), lastName: lastName.trim() });
      await refreshMe();
      router.replace('/kyc');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return <Screen>
    <H1>Complete your profile</H1>
    <Field label="First name" value={firstName} onChangeText={setFirstName} autoComplete="given-name" maxLength={80} />
    <Field label="Surname" value={lastName} onChangeText={setLastName} autoComplete="family-name" maxLength={80} />
    <ErrorText>{error}</ErrorText>
    <Button title="Continue" onPress={save} loading={busy} disabled={!firstName.trim() || !lastName.trim()} />
  </Screen>;
}
