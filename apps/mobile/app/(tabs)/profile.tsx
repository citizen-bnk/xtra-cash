import { useState } from 'react';
import { Linking, Share, Text } from 'react-native';
import { router } from 'expo-router';
import { EMPLOYMENT_LABELS, affiliateInviteLink, formatZAR } from '@xtra/shared';
import { useAuth } from '../../src/auth';
import { Button, Card, ErrorText, H1, H2, Muted, Row, Screen, Status } from '../../src/ui';
import { colors } from '../../src/theme';

export default function Profile() {
  const { me, client, refreshMe, logout } = useAuth();
  const [inviteError, setInviteError] = useState('');
  if (!me) return null;
  const invite = affiliateInviteLink(process.env.EXPO_PUBLIC_WEB_URL || 'https://xtra-cash.com', me.referralCode);

  async function shareInvite() {
    setInviteError('');
    try {
      await Share.share({ message: `Join XTRA-CASH using my invite link:\n${invite}` });
    } catch {
      setInviteError('Could not open sharing. You can copy the invite link.');
    }
  }
  return (
    <Screen>
      <H1>Profile</H1>
      {me.roles.includes('CONSUMER') && <Button title="Offers near you & notification choices" variant="secondary" onPress={() => router.push('/nearby')} />}
      <Card>
        <Row k="Name" v={`${me.firstName} ${me.lastName}`} />
        <Row k="Email" v={me.email} />
        <Row k="Mobile" v={me.phone} />
        <Row k="Wallet" v={formatZAR(me.walletBalanceCents)} />
        <Row k="Verification" v={<Status status={me.kyc?.status ?? 'NOT_STARTED'} />} />
        {me.kyc && <Row k="Employment" v={EMPLOYMENT_LABELS[me.kyc.employmentStatus]} />}
        {me.kyc && <Row k="Income" v={formatZAR(me.kyc.monthlyIncomeCents)} />}
      </Card>
      <Button title="Open my personal data vault" variant="secondary" onPress={() => router.push('/data-vault')} />
      <Button title="Update income & expenses" variant="secondary" onPress={() => router.push('/kyc')} />
      <Card>
        <H2>Invite friends, earn commission</H2>
        {me.affiliate ? (
          <>
            <Muted>Your code: {me.referralCode} · balance {formatZAR(me.affiliate.commissionBalanceCents)}</Muted>
            <Text selectable style={{ color: colors.purple }}>{invite}</Text>
            <Button title="Share my invite" onPress={() => { void shareInvite(); }} />
            <Button title="Open invite link" variant="secondary" onPress={() => {
              setInviteError('');
              void Linking.openURL(invite).catch(() => setInviteError('Could not open the invite link.'));
            }} />
            <ErrorText>{inviteError}</ErrorText>
          </>
        ) : (
          <>
            <Muted>Join the affiliate programme and earn when people you onboard use XTRA-CASH.</Muted>
            <Button title="Become an affiliate" onPress={async () => { await client.affiliate.join(); await refreshMe(); }} />
          </>
        )}
      </Card>
      <Button title="Sign out" variant="danger" onPress={async () => { await logout(); router.replace('/(auth)/welcome'); }} />
    </Screen>
  );
}
