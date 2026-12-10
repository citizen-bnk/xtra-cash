import { useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { formatZAR, type XtraBalance } from '@xtra/shared';
import { colors } from './theme';

export function SpendingPowerDetails({ balance, children }: { balance?: XtraBalance; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  return <>
    <Pressable accessibilityRole="button" accessibilityLabel="View spending power breakdown" disabled={!balance} onPress={() => setOpen(true)}>
      {children ?? <View style={{ padding: 12, borderRadius: 14, backgroundColor: colors.white }}><Text style={{ color: colors.muted, fontSize: 12 }}>Spending power · tap for breakdown</Text><Text style={{ color: colors.ink, fontSize: 20, fontWeight: '900' }}>{balance ? formatZAR(balance.xtraBalanceCents) : '—'}</Text></View>}
    </Pressable>
    <Modal visible={open} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setOpen(false)}>
      <ScrollView contentContainerStyle={{ flexGrow: 1, padding: 22, paddingTop: 36, gap: 14, backgroundColor: colors.surface }}>
        <Text style={{ color: colors.ink, fontSize: 25, fontWeight: '900' }}>Your spending power</Text>
        <Text style={{ color: colors.muted }}>Here’s what makes up the amount available to spend.</Text>
        {balance ? <View style={{ padding: 16, gap: 13, borderRadius: 18, backgroundColor: colors.white }}>
          <Line label="Wallet balance" value={formatZAR(balance.walletBalanceCents ?? balance.walletCents)} />
          <Line label="Available wallet balance" value={formatZAR(balance.availableBalanceCents ?? balance.walletCents)} />
          {(balance.pendingWalletCents ?? 0) > 0 ? <Line label="Pending reconciliation" value={formatZAR(balance.pendingWalletCents ?? 0)} pending /> : null}
          <Line label="Matched lender offers" value={formatZAR(balance.creditCents)} />
          <View style={{ height: 1, backgroundColor: colors.line }} />
          <Line label="Total spending power" value={formatZAR(balance.xtraBalanceCents)} bold />
        </View> : null}
        {balance?.offers.filter(o => (o.spendableCents ?? 0) > 0).map(offer => <View key={offer.offerId} style={{ padding: 14, borderRadius: 14, backgroundColor: colors.white }}><Line label={`${offer.lenderName} · ${offer.offerName}`} value={formatZAR(offer.spendableCents ?? 0)} /><Text style={{ marginTop: 4, color: colors.muted, fontSize: 12 }}>{offer.termMonths} months</Text></View>)}
        <Text style={{ color: colors.muted, fontSize: 12, lineHeight: 18 }}>Lender credit is an eligible offer amount, not cash already held in your wallet. Loan terms apply when you use it.</Text>
        <Pressable accessibilityRole="button" onPress={() => setOpen(false)} style={{ alignItems: 'center', padding: 14, borderRadius: 28, backgroundColor: colors.purple }}><Text style={{ color: colors.white, fontWeight: '800' }}>Done</Text></Pressable>
      </ScrollView>
    </Modal>
  </>;
}

function Line({ label, value, bold = false, pending = false }: { label: string; value: string; bold?: boolean; pending?: boolean }) {
  return <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}><Text style={{ flex: 1, color: pending ? '#92400e' : colors.ink, fontWeight: bold ? '800' : '500' }}>{label}</Text><Text style={{ color: pending ? '#92400e' : colors.ink, fontWeight: '900', fontVariant: ['tabular-nums'] }}>{value}</Text></View>;
}
