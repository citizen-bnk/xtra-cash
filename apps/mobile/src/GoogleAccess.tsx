import { useRef, useState } from 'react';
import { Platform } from 'react-native';
import { router } from 'expo-router';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { useApi, useAuth, errorMessage } from './auth';
import { Button, ErrorText, Muted } from './ui';

const callbackUrl = 'xtracash://google-sign-in';

export function GoogleAccess({ signup = false, referralCode }: { signup?: boolean; referralCode?: string }) {
  const { client, refreshMe } = useAuth();
  const { data } = useApi(c => c.request<{ google: boolean }>('GET', '/auth/passwordless/configuration'));
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const active = useRef(false);

  async function start() {
    if (signup && !confirm) {
      setConfirm(true);
      return;
    }
    if (active.current) return;
    active.current = true;
    setBusy(true);
    setError(null);
    try {
      const { url, state, binding } = await client.request<{ url: string; state: string; binding: string }>(
        'POST', '/auth/passwordless/google/start',
        { client: 'native', intent: signup ? 'signup' : 'login', ...(signup ? { consent: true } : {}) },
      );
      const result = await WebBrowser.openAuthSessionAsync(url, callbackUrl);
      if (result.type !== 'success') return;
      const callback = Linking.parse(result.url);
      const { code, state: returnedState, error: providerError } = callback.queryParams ?? {};
      if (callback.scheme !== 'xtracash' || callback.hostname !== 'google-sign-in' ||
          returnedState !== state || providerError || typeof code !== 'string' || !code) {
        throw new Error('Google sign-in did not complete. Please try again.');
      }
      const account = await client.auth.finishSocial({ code, state, binding });
      if ('signupRequired' in account) {
        if (account.existingAccount || !account.signupToken) {
          throw new Error('This Google email already has an XTRA-CASH account. Sign in with your original method, then connect Google from your profile.');
        }
        router.push({ pathname: '/(auth)/register', params: { googleSignupToken: account.signupToken, googleEmail: account.email, googleFirstName: account.firstName, googleLastName: account.lastName, ...(referralCode ? { ref: referralCode } : {}) } });
        return;
      }
      const me = await refreshMe();
      if (!me) throw new Error('Could not load your account. Please sign in again.');
      router.replace(!me.profileComplete ? '/(auth)/complete-profile' : signup ? '/kyc' : '/(tabs)');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      active.current = false;
      setBusy(false);
    }
  }

  if (!data?.google || Platform.OS === 'web') return null;
  return <>
    {confirm && <Muted>By continuing, you agree to the XTRA-CASH Terms &amp; Conditions and Privacy Policy.</Muted>}
    <Button title={confirm ? 'Agree and continue with Google' : signup ? 'Sign up with Google' : 'Sign in with Google'} onPress={start} loading={busy} />
    <ErrorText>{error}</ErrorText>
  </>;
}
