import { useState } from 'react';
import { router } from 'expo-router';
import { errorMessage, useAuth } from '../../src/auth';
import { Button, ErrorText, Field, H1, Muted, Screen } from '../../src/ui';

export default function ResetPassword() {
  const { client } = useAuth();
  const [step, setStep] = useState<'email' | 'code' | 'done'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [visible, setVisible] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit() {
    setError('');
    if (step === 'code' && password !== confirmation) {
      setError('Your passwords must match.');
      return;
    }
    setBusy(true);
    try {
      if (step === 'email') {
        await client.auth.requestPasswordReset(email.trim());
        setStep('code');
      } else {
        await client.auth.finishPasswordReset(code.trim(), password);
        setPassword('');
        setConfirmation('');
        setCode('');
        setStep('done');
      }
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return <Screen>
    <H1>Reset your password</H1>
    {step === 'email' && <Field label="Account email address" keyboardType="email-address" autoComplete="email" autoCapitalize="none" value={email} onChangeText={setEmail} />}
    {step === 'code' && <>
      <Muted>If the email belongs to an active account, a reset code will arrive shortly. Check your spam folder too.</Muted>
      <Field label="Reset code" autoCapitalize="none" autoCorrect={false} autoComplete="one-time-code" value={code} onChangeText={setCode} />
      <Button variant="secondary" title={visible ? 'Hide passwords' : 'Show passwords'} onPress={() => setVisible(value => !value)} />
      <Field label="New password" hint="Use at least 12 characters." autoComplete="new-password" secureTextEntry={!visible} value={password} onChangeText={setPassword} />
      <Field label="Confirm new password" secureTextEntry={!visible} value={confirmation} onChangeText={setConfirmation} />
    </>}
    {step === 'done' && <Muted>Password updated. Sign in with your new password.</Muted>}
    <ErrorText>{error}</ErrorText>
    {step !== 'done' && <Button title={step === 'email' ? 'Email reset code' : 'Update password'} onPress={() => { void submit(); }} loading={busy}
      disabled={step === 'email' ? !email.trim() : !code.trim() || password.length < 12 || !confirmation} />}
    {step === 'code' && <Button variant="secondary" title="Request another code" disabled={busy} onPress={() => { setCode(''); setError(''); setStep('email'); }} />}
    <Button variant={step === 'done' ? 'primary' : 'secondary'} title="Back to sign-in" disabled={busy} onPress={() => router.replace('/(auth)/login')} />
  </Screen>;
}
