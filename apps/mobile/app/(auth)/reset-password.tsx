import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { PASSWORD_RESET_CODE_LENGTH, PASSWORD_RESET_MIN_PASSWORD_LENGTH, passwordResetDigits } from '@xtra/shared';
import { router } from 'expo-router';
import { errorMessage, useAuth } from '../../src/auth';
import { Button, ErrorText, Field, H1, Muted, Screen } from '../../src/ui';
import { colors } from '../../src/theme';

export default function ResetPassword() {
  const { client } = useAuth();
  const [step, setStep] = useState<'email' | 'code' | 'done'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [codeFocused, setCodeFocused] = useState(false);
  const [visible, setVisible] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit() {
    setError('');
    if (step === 'code' && (code.length !== PASSWORD_RESET_CODE_LENGTH || password !== confirmation)) {
      setError(code.length !== PASSWORD_RESET_CODE_LENGTH ? 'Enter the six digits from your email.' : 'Your passwords must match.');
      return;
    }
    setBusy(true);
    try {
      if (step === 'email') {
        await client.auth.requestPasswordReset(email);
        setStep('code');
      } else {
        await client.auth.finishPasswordReset(email, code, password);
        setVisible(false);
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
      <Muted>Enter the six-digit code sent to your email. Check your spam folder too.</Muted>
      <View style={styles.codeField}>
        <View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={styles.cells}>
          {Array.from({ length: PASSWORD_RESET_CODE_LENGTH }, (_, index) => (
            <View key={index} style={[styles.cell, codeFocused && index === Math.min(code.length, PASSWORD_RESET_CODE_LENGTH - 1) && styles.activeCell]}>
              <Text style={styles.digit}>{code[index] ?? ''}</Text>
            </View>
          ))}
        </View>
        <TextInput
          accessibilityLabel="Six-digit reset code"
          testID="password-reset-code"
          keyboardType="number-pad"
          autoComplete="one-time-code"
          textContentType="oneTimeCode"
          importantForAutofill="yes"
          autoCorrect={false}
          caretHidden
          value={code}
          onChangeText={value => setCode(passwordResetDigits(value))}
          onFocus={() => setCodeFocused(true)}
          onBlur={() => setCodeFocused(false)}
          style={styles.codeInput}
        />
      </View>
      <Button variant="secondary" title={visible ? 'Hide passwords' : 'Show passwords'} onPress={() => setVisible(value => !value)} />
      <Field label="New password" testID="password-reset-new-password" hint={`Use at least ${PASSWORD_RESET_MIN_PASSWORD_LENGTH} characters.`} autoComplete="new-password" secureTextEntry={!visible} value={password} onChangeText={setPassword} />
      <Field label="Confirm new password" testID="password-reset-confirmation" secureTextEntry={!visible} value={confirmation} onChangeText={setConfirmation} />
    </>}
    {step === 'done' && <Muted>Password updated. Sign in with your new password.</Muted>}
    <ErrorText>{error}</ErrorText>
    {step !== 'done' && <Button title={step === 'email' ? 'Email reset code' : 'Update password'} onPress={() => { void submit(); }} loading={busy}
      disabled={step === 'email' ? !email.trim() : code.length !== PASSWORD_RESET_CODE_LENGTH || password.length < PASSWORD_RESET_MIN_PASSWORD_LENGTH || !confirmation} />}
    {step === 'code' && <Button variant="secondary" title="Request another code" disabled={busy} onPress={() => { setCode(''); setVisible(false); setError(''); setStep('email'); }} />}
    <Button variant={step === 'done' ? 'primary' : 'secondary'} title="Back to sign-in" disabled={busy} onPress={() => router.replace('/(auth)/login')} />
  </Screen>;
}

const styles = StyleSheet.create({
  codeField: { position: 'relative' },
  cells: { flexDirection: 'row', gap: 8 },
  cell: { flex: 1, height: 48, borderRadius: 12, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  activeCell: { borderWidth: 2, borderColor: colors.purple },
  digit: { color: colors.ink, fontSize: 22, fontWeight: '700' },
  codeInput: { ...StyleSheet.absoluteFillObject, color: 'transparent', backgroundColor: 'transparent' },
});
