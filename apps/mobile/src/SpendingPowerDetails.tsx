import { useState, type ReactNode } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { formatZAR, type XtraBalance } from '@xtra/shared';
import { colors } from './theme';

export function SpendingPowerDetails({ balance, children }: { balance?: XtraBalance; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const fullBalance = balance ? balance.balanceCents ?? balance.xtraBalanceCents + (balance.pendingWalletCents ?? 0) : 0;
  const hasPending = (balance?.pendingWalletCents ?? 0) > 0;
  return <>
    <Pressable accessibilityRole={hasPending ? 'button' : undefined} accessibilityLabel={hasPending ? 'View spending power and pending balance details' : undefined} disabled={!hasPending} onPress={() => setOpen(true)}>
      {children ?? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9, padding: 10, borderRadius: 14, backgroundColor: colors.white }}><Ionicons name="wallet-outline" size={18} color={colors.purple} /><View style={{ flex: 1 }}><Text style={{ color: colors.muted, fontSize: 10, lineHeight: 12 }}>Spending power</Text><Text style={{ color: colors.ink, fontSize: 16, fontWeight: '900' }}>{balance ? formatZAR(fullBalance) : '—'}</Text><Text style={{ color: colors.muted, fontSize: 10, lineHeight: 13 }}>Available: <Text style={{ fontWeight: '900' }}>{balance ? formatZAR(balance.xtraBalanceCents) : '—'}</Text></Text></View>{hasPending ? <Ionicons name="chevron-forward" size={16} color={colors.purple} /> : null}</View>}
    </Pressable>
    <Modal visible={open} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setOpen(false)}>
      <ScrollView contentContainerStyle={{ flexGrow: 1, padding: 16, paddingTop: 24, gap: 10, backgroundColor: colors.surface }}>
        <Text style={{ color: colors.ink, fontSize: 21, fontWeight: '900' }}>Your balance</Text>
        {balance ? <View style={{ padding: 13, gap: 9, borderRadius: 16, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line }}>
          <Line label="Balance" value={formatZAR(fullBalance)} bold highlight />
          <View style={{ height: 1, backgroundColor: colors.line }} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 10 }}>
            <View style={{ width: '50%', paddingRight: 6 }}><Line label="Spending power" value={formatZAR(balance.xtraBalanceCents)} compact green /></View>
            <View style={{ width: '50%', paddingLeft: 6 }}><Line label="Available balance" value={formatZAR(balance.availableBalanceCents ?? balance.walletCents)} compact green /></View>
            <View style={{ width: '50%', paddingRight: 6 }}><Line label="Lender offers" value={formatZAR(balance.creditCents)} compact /></View>
            {(balance.pendingWalletCents ?? 0) > 0 ? <View style={{ width: '50%', paddingLeft: 6 }}><Line label="Pending deposit" value={formatZAR(balance.pendingWalletCents ?? 0)} compact pending /></View> : null}
          </View>
        </View> : null}
        {balance?.offers.some(o => (o.spendableCents ?? 0) > 0) ? <View style={{ paddingHorizontal: 12, borderRadius: 14, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line }}>
          <Text style={{ paddingTop: 9, color: colors.muted, fontSize: 10, fontWeight: '800', letterSpacing: 0.7 }}>OFFERS BY LENDER</Text>
          {balance.offers.filter(o => (o.spendableCents ?? 0) > 0).map((offer, index) => <View key={offer.offerId} style={{ minHeight: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, borderTopWidth: index === 0 ? 0 : 1, borderColor: colors.line, paddingVertical: 7 }}>
            <Text numberOfLines={1} style={{ flex: 1, color: colors.ink, fontSize: 13, fontWeight: '600' }}>{offer.lenderName}<Text style={{ color: colors.muted, fontWeight: '400' }}> · {offer.termMonths} mo</Text></Text>
            <Text style={{ color: colors.purple, fontSize: 13, fontWeight: '900', fontVariant: ['tabular-nums'] }}>{formatZAR(offer.spendableCents ?? 0)}</Text>
          </View>)}
        </View> : null}
        <Text style={{ color: colors.muted, fontSize: 11, lineHeight: 15 }}>Balance includes deposits pending reconciliation. Spending power shows what can be used now. Offers are credit, not wallet cash.</Text>
        <Pressable accessibilityRole="button" onPress={() => setOpen(false)} style={{ alignItems: 'center', paddingVertical: 11, borderRadius: 24, backgroundColor: colors.purple }}><Text style={{ color: colors.white, fontWeight: '800' }}>Done</Text></Pressable>
      </ScrollView>
    </Modal>
  </>;
}

function Line({ label, value, bold = false, compact = false, pending = false, green = false, highlight = false }: { label: string; value: string; bold?: boolean; compact?: boolean; pending?: boolean; green?: boolean; highlight?: boolean }) {
  const color = pending ? '#92400e' : green ? '#087443' : highlight ? colors.purple : colors.ink;
  return <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 6 }}><Text numberOfLines={1} style={{ flex: 1, color: compact ? colors.muted : color, fontSize: compact ? 11 : bold ? 12 : 13, fontWeight: bold ? '800' : '500' }}>{label}</Text><Text style={{ color, fontSize: highlight ? 20 : compact ? 12 : 13, fontWeight: '900', fontVariant: ['tabular-nums'] }}>{value}</Text></View>;
}
