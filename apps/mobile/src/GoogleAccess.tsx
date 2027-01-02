import { useRef, useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { useApi, useAuth, errorMessage } from './auth';
import { ErrorText, Muted } from './ui';
import { colors } from './theme';

const callbackFor = (provider: 'google' | 'linkedin') => `xtracash://${provider}-sign-in`;

export function GoogleAccess({ signup = false }: { signup?: boolean }) {
  const { client, refreshMe } = useAuth();
  const { data } = useApi(c => c.request<{ google: boolean; linkedin: boolean }>('GET', '/auth/passwordless/configuration'));
  const [confirmProvider, setConfirmProvider] = useState<'google' | 'linkedin' | null>(null);
  const [busyProvider, setBusyProvider] = useState<'google' | 'linkedin' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const active = useRef(false);

  async function start(provider: 'google' | 'linkedin') {
    if (signup && confirmProvider !== provider) {
      setConfirmProvider(provider);
      setError(null);
      return;
    }
    if (active.current) return;
    active.current = true;
    setBusyProvider(provider);
    setError(null);
    try {
      const { url, state, binding } = await client.auth.startSocialAccount({ provider, client: 'native', intent: signup ? 'signup' : 'login', ...(signup ? { consent: true } : {}) });
      const result = await WebBrowser.openAuthSessionAsync(url, callbackFor(provider));
      if (result.type !== 'success') return;
      const callback = Linking.parse(result.url);
      const { code, state: returnedState, error: providerError } = callback.queryParams ?? {};
      if (callback.scheme !== 'xtracash' || callback.hostname !== `${provider}-sign-in` || returnedState !== state || providerError || typeof code !== 'string' || !code) {
        throw new Error(`${provider === 'google' ? 'Google' : 'LinkedIn'} sign-in did not complete. Please try again.`);
      }
      const account = await client.auth.finishSocial({ code, state, binding });
      if ('signupRequired' in account) {
        if (account.existingAccount || !account.signupToken) {
          throw new Error(`This ${provider === 'google' ? 'Google' : 'LinkedIn'} email already has an XTRA-CASH account. Sign in with your email and password.`);
        }
        router.push({ pathname: '/(auth)/register', params: { socialSignupProvider: provider, socialSignupToken: account.signupToken, socialEmail: account.email, socialFirstName: account.firstName, socialLastName: account.lastName } });
        return;
      }
      const me = await refreshMe();
      if (!me) throw new Error('Could not load your account. Please sign in again.');
      router.replace(!me.profileComplete ? '/(auth)/complete-profile' : signup ? '/kyc' : '/(tabs)');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      active.current = false;
      setBusyProvider(null);
    }
  }

  if (Platform.OS === 'web') return null;
  const googleReady = data?.google === true;
  const linkedinReady = data?.linkedin === true;
  return <View style={{ gap: 9 }}>
    <View style={{ flexDirection: 'row', gap: 9 }}>
      <Pressable accessibilityRole="button" accessibilityState={{ disabled: !googleReady, busy: busyProvider === 'google' }} disabled={!googleReady || !!busyProvider} onPress={() => void start('google')} style={({ pressed }) => ({ flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 12, borderWidth: 1, borderColor: '#cbd5e1', backgroundColor: '#fff', opacity: pressed ? 0.8 : googleReady ? 1 : 0.55, paddingHorizontal: 8 })}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}><Text style={{ color: '#4285f4', fontSize: 18, fontWeight: '900' }}>G</Text><Text style={{ color: colors.ink, fontSize: 13, fontWeight: '700' }}>{busyProvider === 'google' ? 'Connecting…' : 'Google'}</Text></View>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityState={{ disabled: !linkedinReady, busy: busyProvider === 'linkedin' }} disabled={!linkedinReady || !!busyProvider} onPress={() => void start('linkedin')} style={({ pressed }) => ({ flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 12, borderWidth: 1, borderColor: '#0a66c2', backgroundColor: '#0a66c2', opacity: pressed ? 0.85 : linkedinReady ? 1 : 0.55, paddingHorizontal: 8 })}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}><Text style={{ color: '#0a66c2', backgroundColor: '#fff', borderRadius: 3, overflow: 'hidden', fontSize: 12, fontWeight: '900', paddingHorizontal: 3 }}>in</Text><Text style={{ color: '#fff', fontSize: 13, fontWeight: '800' }}>{busyProvider === 'linkedin' ? 'Connecting…' : 'LinkedIn'}</Text></View>
      </Pressable>
    </View>
    {signup && confirmProvider && <View style={{ gap: 8, borderRadius: 12, backgroundColor: '#f7f1fb', padding: 12 }}>
      <Muted>By continuing, you agree to the XTRA-CASH Terms &amp; Conditions and Privacy Policy.</Muted>
      <Pressable accessibilityRole="button" onPress={() => void start(confirmProvider)} style={{ minHeight: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: confirmProvider === 'linkedin' ? '#0a66c2' : '#5c2394' }}><Text style={{ color: '#fff', fontWeight: '800' }}>Agree and continue with {confirmProvider === 'linkedin' ? 'LinkedIn' : 'Google'}</Text></Pressable>
    </View>}
    {!linkedinReady && <Muted style={{ fontSize: 11, textAlign: 'center' }}>LinkedIn sign-in is awaiting its secure connection.</Muted>}
    {data && !googleReady && <Muted style={{ fontSize: 11, textAlign: 'center' }}>Google sign-in is currently paused. Use your email and password, or try again later.</Muted>}
    <ErrorText>{error}</ErrorText>
  </View>;
}
