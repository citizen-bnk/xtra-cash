import { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { describeLoanRequest, formatZAR, LOAN_REQUEST_TABS, type LoanRequestTab } from '@xtra/shared';
import { useApi, useAuth } from '../../src/auth';
import { Button, Card, ErrorText, H1, Loading, Muted, Screen, Status } from '../../src/ui';
import { useNativeLoanIntake } from '../../src/launch-status';
import { colors } from '../../src/theme';

export default function Loans() {
  const { me } = useAuth();
  const intake = useNativeLoanIntake();
  const loans = useApi((c) => c.consumer.loans());
  const [tab, setTab] = useState<LoanRequestTab>('recent');
  const [page, setPage] = useState(0);
  const applications = useApi(async c => ({ tab, page, ...(await c.consumer.personalApplicationPage(tab, page)) }), [me?.id, tab, page]);
  const requestPage = applications.data?.tab === tab && applications.data.page === page ? applications.data : undefined;
  const tabInfo = LOAN_REQUEST_TABS.find(item => item.id === tab)!;
  useFocusEffect(useCallback(() => {
    void loans.reload();
    void applications.reload();
  }, [loans.reload, applications.reload]));
  const owed = loans.data?.filter((l) => l.status !== 'SETTLED').reduce((s, l) => s + l.outstandingCents, 0);
  return (
    <Screen refreshing={loans.loading || applications.loading} onRefresh={() => { void loans.reload(); void applications.reload(); void intake.reload(); }}>
      <View style={{ gap: 4 }}>
        <H1>Loans</H1>
        <Muted>Applications and repayments in one place.</Muted>
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={{ color: colors.ink, fontSize: 18, fontWeight: '800' }}>Your applications</Text>
        {intake.available ? <Pressable accessibilityRole="button" onPress={() => router.push('/personal-loan')} style={{ minHeight: 44, justifyContent: 'center' }}>
          <Text style={{ color: colors.brandDark, fontWeight: '800' }}>Get a new loan +</Text>
        </Pressable> : <Muted>Paused</Muted>}
      </View>
      {!intake.available && <Muted>{intake.message}</Muted>}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {LOAN_REQUEST_TABS.map(item => {
          const selected = item.id === tab;
          return <Pressable key={item.id} accessibilityRole="button" accessibilityState={{ selected }}
            onPress={() => { setTab(item.id); setPage(0); }}
            style={{ minHeight: 44, paddingHorizontal: 12, justifyContent: 'center', borderRadius: 22, borderWidth: 1, borderColor: selected ? colors.purple : colors.line, backgroundColor: selected ? colors.purple : colors.white }}>
            <Text style={{ color: selected ? colors.white : colors.brandDark, fontWeight: '700' }}>{item.label}</Text>
          </Pressable>;
        })}
      </View>
      <Muted style={{ fontSize: 12 }}>{tabInfo.description}</Muted>
      {applications.error ? <><ErrorText>{applications.error}</ErrorText><Button title="Try again" variant="secondary" onPress={() => { void applications.reload(); }} /></> : null}
      {!requestPage ? (applications.loading || !applications.error ? <Loading /> : null) :
        requestPage.items.length === 0 && page === 0 && (tab === 'recent' || tab === 'all') ? (
        <Card style={{ alignItems: 'center', paddingVertical: 22 }}>
          <Text style={{ color: colors.ink, fontWeight: '800', fontSize: 17 }}>Your first loan starts here</Text>
          <Muted style={{ textAlign: 'center' }}>Choose an amount and term. Your applications will appear here.</Muted>
          {intake.available && <Button title="Take your first loan" onPress={() => router.push('/personal-loan')} />}
        </Card>
      ) : !requestPage.items.length ? <Card><Muted>{page === 0 ? `No requests in ${tabInfo.label.toLowerCase()}.` : 'No requests on this page.'}</Muted></Card> :
        requestPage.items.map((application) => (
        <Pressable key={application.id} accessibilityRole="button" onPress={() => router.push({ pathname: '/personal-loan', params: { applicationId: application.id } })}>
          <Card>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
              <Text style={{ color: colors.ink, fontWeight: '800', flex: 1 }}>{formatZAR(application.amountCents)} · {application.termMonths} months</Text>
              <Status status={application.status} />
            </View>
            <Muted style={{ fontSize: 12 }}>{application.purpose} · {new Date(application.createdAt).toLocaleDateString('en-ZA')}</Muted>
            <View style={{ height: 3, backgroundColor: colors.line, borderRadius: 99, overflow: 'hidden', marginTop: 4 }}>
              <View style={{ width: `${describeLoanRequest(application.status).progress}%`, height: '100%', backgroundColor: colors.brand }} />
            </View>
            <Text style={{ color: colors.brandDark, fontSize: 12, fontWeight: '700', marginTop: 3 }}>{application.status === 'OFFERED' ? 'Offer ready · Tap to review' : application.status === 'ACTION_REQUIRED' ? 'Action needed · Tap to respond' : 'Tap to view progress'}</Text>
          </Card>
        </Pressable>
      ))}

      {tab !== 'recent' && requestPage && (page > 0 || requestPage.hasNextPage) ?
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <Button title="Previous" variant="secondary" disabled={page === 0} onPress={() => setPage(page - 1)} />
          <Muted>Page {page + 1}</Muted>
          <Button title="Next" variant="secondary" disabled={!requestPage.hasNextPage} onPress={() => setPage(page + 1)} />
        </View> : null}
      <View style={{ height: 1, backgroundColor: colors.line, marginVertical: 4 }} />
      <View style={{ gap: 4 }}>
        <Text style={{ color: colors.ink, fontSize: 18, fontWeight: '800' }}>Active repayments</Text>
        {owed !== undefined ? <Muted>You owe {formatZAR(owed)} in total.</Muted> : null}
      </View>
      {loans.error ? <ErrorText>{loans.error}</ErrorText> : null}
      {loans.data?.length === 0 ? <Card><Muted>No active repayments.</Muted></Card> : null}
      {loans.data?.map((l) => (
        <Pressable key={l.id} onPress={() => router.push(`/loan/${l.id}`)}>
          <Card>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ fontWeight: '700', color: colors.ink }}>{l.lenderName}</Text>
              <Status status={l.status} />
            </View>
            <Muted style={{ fontSize: 12 }}>{l.offerName} · borrowed {formatZAR(l.principalCents)} on {new Date(l.createdAt).toLocaleDateString('en-ZA')}</Muted>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Muted style={{ fontSize: 12 }}>{l.nextDue ? `Next due ${new Date(l.nextDue.dueDate).toLocaleDateString('en-ZA')}` : 'Paid up'}</Muted>
              <Text style={{ fontWeight: '800', color: colors.ink }}>{formatZAR(l.outstandingCents)}</Text>
            </View>
          </Card>
        </Pressable>
      ))}
    </Screen>
  );
}
