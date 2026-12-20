import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { XtraClient, type NearbyCampaign } from '@xtra/shared';
import { API_URL, tokenStore } from './session';
const DEVICE = 'xtra.marketing-device';
const client = () => new XtraClient({ baseUrl: API_URL, tokens: tokenStore });
Notifications.setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }) });
export async function reportLocation(point: Location.LocationObject, api = client()) {
  if ((point.coords.accuracy ?? 10000) > 1000 || Date.now() - point.timestamp > 300000) return { offers: [] as NearbyCampaign[], needsVerification: false };
  return api.request<{ offers: NearbyCampaign[]; needsVerification: boolean }>('POST', '/marketing/location', { latitude: point.coords.latitude, longitude: point.coords.longitude, accuracy: point.coords.accuracy ?? 1000, capturedAt: new Date(point.timestamp).toISOString() });
}
export async function enableNativePush() {
  const api = client(), config = await api.request<{ nativePush: boolean }>('GET', '/marketing/preferences');
  if (!config.nativePush) throw new Error('Native push delivery is not enabled yet.');
  if (Platform.OS === 'android') await Notifications.setNotificationChannelAsync('offers', { name: 'Nearby offers', importance: Notifications.AndroidImportance.DEFAULT });
  if ((await Notifications.requestPermissionsAsync()).status !== 'granted') throw new Error('Notifications are not allowed. You can change this in device settings.');
  const projectId = Constants.easConfig?.projectId || process.env.EXPO_PUBLIC_EAS_PROJECT_ID;
  if (!projectId) throw new Error('This app build needs an EAS project connection before push can be enabled.');
  const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  const device = await api.request<{ id: string }>('POST', '/marketing/devices', { platform: 'EXPO', payload: { token } });
  await SecureStore.setItemAsync(DEVICE, device.id);
}
export async function unregisterNearbyDevice() {
  const device = await SecureStore.getItemAsync(DEVICE);
  if (device) { await client().request('DELETE', `/marketing/devices/${device}`).catch(() => {}); await SecureStore.deleteItemAsync(DEVICE); }
}
