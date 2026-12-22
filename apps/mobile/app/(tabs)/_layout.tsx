import { Redirect, Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { View } from 'react-native';
import { useAuth } from '../../src/auth';
import { Loading } from '../../src/ui';
import { colors } from '../../src/theme';
import { useAdaptiveNavigation } from '../../src/AdaptiveWindow';
import { CustomerHeaderActions } from '../../src/CustomerHeaderActions';

const icon = (name: keyof typeof Ionicons.glyphMap) => ({ color, size }: { color: string; size: number }) => <Ionicons name={name} color={color} size={size} />;

export default function TabsLayout() {
  const { me, loading } = useAuth();
  const { rail, dockStyle, barHeight } = useAdaptiveNavigation();
  if (loading) return <Loading />;
  if (!me) return <Redirect href="/(auth)/login" />;
  return (
    <Tabs screenOptions={{ headerShown: true, headerTitle: 'XTRA-CASH', headerTitleStyle: { color: colors.white, fontWeight: '800' }, headerShadowVisible: false, headerStyle: { backgroundColor: colors.purple }, headerRight: () => <CustomerHeaderActions />, tabBarActiveTintColor: colors.purple, tabBarInactiveTintColor: colors.ink2, tabBarPosition: rail ? 'left' : 'bottom', tabBarLabelPosition: 'below-icon', tabBarStyle: rail ? { width: 76, backgroundColor: colors.white, borderRightWidth: 1, borderRightColor: colors.line } : { backgroundColor: colors.white, borderTopColor: colors.line, height: barHeight, paddingTop: 6, paddingBottom: 10, ...dockStyle }, tabBarLabelStyle: { fontSize: 11, fontWeight: '700' } }}>
      <Tabs.Screen name="index" options={{ title: 'Home', tabBarIcon: icon('home-outline') }} />
      <Tabs.Screen name="loans" options={{ title: 'Loans', tabBarIcon: icon('cash-outline') }} />
      <Tabs.Screen name="assistant" options={{ title: 'Assistant', headerShown: false, tabBarStyle: rail ? { width: 76, backgroundColor: colors.white } : { display: 'none' }, tabBarIcon: rail ? icon('sparkles') : () => <View style={{ width: 58, height: 58, marginTop: -20, borderRadius: 29, borderWidth: 3, borderColor: colors.white, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.purple, elevation: 6 }}><Ionicons name="sparkles" size={28} color={colors.white} /></View> }} />
      <Tabs.Screen name="pay" options={{ title: 'Pay', tabBarIcon: icon('scan-outline') }} />
      <Tabs.Screen name="more" options={{ title: 'More', tabBarIcon: icon('ellipsis-horizontal') }} />
      <Tabs.Screen name="card" options={{ href: null }} />
      <Tabs.Screen name="activity" options={{ href: null }} />
      <Tabs.Screen name="profile" options={{ href: null }} />
    </Tabs>
  );
}
