'use client';

import { useCallback, useEffect, useState } from 'react';
import { Bell, BellOff, LoaderCircle } from 'lucide-react';
import { Button } from './components';
import { useAuth } from './api';

type PushConfiguration = { push: boolean; vapidPublicKey: string | null };
type PushState = 'checking' | 'enabled' | 'disabled' | 'unsupported';

function isIosDevice() {
  return /iPhone|iPad|iPod/i.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function isInstalledPwa() {
  return window.matchMedia('(display-mode: standalone)').matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

function applicationServerKey(value: string) {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const decoded = atob(base64 + '='.repeat((4 - base64.length % 4) % 4));
  return Uint8Array.from(decoded, char => char.charCodeAt(0));
}

export function WebPushSettings() {
  const { client } = useAuth();
  const [state, setState] = useState<PushState>('checking');
  const [supported, setSupported] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>('default');
  const [configuration, setConfiguration] = useState<PushConfiguration | null>(null);
  const [configChecked, setConfigChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const refresh = useCallback(async () => {
    const capable = typeof window !== 'undefined' && 'serviceWorker' in navigator
      && 'PushManager' in window && 'Notification' in window;
    setSupported(capable);
    if (!capable) {
      setPermission('unsupported');
      setState('unsupported');
      return;
    }
    setPermission(Notification.permission);
    try {
      const config = await client.request<PushConfiguration>('GET', '/notifications/configuration');
      setConfiguration(config);
      setConfigChecked(true);
      const registration = await navigator.serviceWorker.getRegistration('/');
      const subscription = await registration?.pushManager.getSubscription();
      setState(config.push && !!subscription && Notification.permission === 'granted' ? 'enabled' : 'disabled');
    } catch (error) {
      setConfiguration(null);
      setConfigChecked(false);
      setState('disabled');
      setMessage(error instanceof Error ? error.message : 'Could not check notification settings.');
    }
  }, [client]);

  useEffect(() => { void refresh(); }, [refresh]);

  async function enable() {
    setBusy(true);
    setMessage('');
    try {
      if (!supported) throw new Error('This browser does not support push notifications. You can still use the notification bell in XTRA-CASH.');
      if (isIosDevice() && !isInstalledPwa()) throw new Error('On iPhone or iPad, add XTRA-CASH to your Home Screen, open it there, then enable notifications.');
      const config = configuration ?? await client.request<PushConfiguration>('GET', '/notifications/configuration');
      setConfiguration(config);
      setConfigChecked(true);
      if (!config.push || !config.vapidPublicKey) throw new Error('Push delivery is not active on the server yet. Email and the in-app notification bell remain available.');
      const permissionResult = await Notification.requestPermission();
      setPermission(permissionResult);
      if (permissionResult !== 'granted') throw new Error(permissionResult === 'denied'
        ? 'Notifications are blocked for this site in device or browser settings.'
        : 'Allow notifications to receive XTRA-CASH account alerts.');

      const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription()
        || await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: applicationServerKey(config.vapidPublicKey) });
      const payload = subscription.toJSON();
      if (!payload.keys?.p256dh || !payload.keys.auth) throw new Error('This device did not return a valid push subscription. Please try again.');
      await client.request('POST', '/notifications/devices', {
        endpoint: subscription.endpoint,
        keys: { p256dh: payload.keys.p256dh, auth: payload.keys.auth },
      });
      setState('enabled');
      setMessage('Account notifications are enabled on this device.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not enable notifications.');
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    setMessage('');
    try {
      const registration = await navigator.serviceWorker.getRegistration('/');
      const subscription = await registration?.pushManager.getSubscription();
      if (subscription) {
        await client.request('DELETE', '/notifications/devices', { endpoint: subscription.endpoint });
        await subscription.unsubscribe();
      }
      setState('disabled');
      setMessage('Account notifications are turned off on this device.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not turn off notifications.');
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  const enabled = state === 'enabled';
  const unavailable = state === 'unsupported' || !configChecked || !configuration?.push;

  return <section className="mt-4 rounded-2xl border border-[#e0d2ea] bg-white/80 p-4 text-[#1b1030]">
    <div className="flex items-start gap-3">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#f2e4fc] text-[#7600bb]">{enabled ? <Bell className="h-5 w-5" /> : <BellOff className="h-5 w-5" />}</span>
      <div className="min-w-0 flex-1"><h3 className="font-bold">Account notifications</h3><p className="mt-0.5 text-xs text-muted">Loan and wallet updates on this device. Separate from marketing.</p></div>
      {state === 'checking' ? <LoaderCircle aria-label="Checking" className="h-5 w-5 animate-spin text-[#7600bb]" />
        : enabled ? <Button size="sm" variant="secondary" disabled={busy} onClick={() => void disable()}>{busy ? 'Saving…' : 'Turn off'}</Button>
          : <Button size="sm" disabled={busy || unavailable || permission === 'denied'} onClick={() => void enable()}>{busy ? 'Enabling…' : permission === 'denied' ? 'Blocked' : 'Enable'}</Button>}
    </div>
    {state === 'unsupported' && <p className="mt-3 text-xs text-muted">This browser cannot receive device notifications. In-app alerts are still available.</p>}
    {permission === 'denied' && <p className="mt-3 text-xs text-muted">Notifications are blocked in browser or device settings. Allow them for this site, then return here and enable them.</p>}
    {configChecked && !configuration?.push && state !== 'checking' && <p className="mt-3 text-xs text-muted">Push delivery is not fully configured on the server yet. The in-app notification bell still works.</p>}
    {isIosDeviceSafe() && !isStandaloneSafe() && state !== 'enabled' && <p className="mt-3 text-xs text-muted">On iPhone and iPad, install the PWA from Safari and open it from your Home Screen first.</p>}
    {message && <p role="status" className="mt-3 text-xs font-medium text-[#5c2394]">{message}</p>}
  </section>;
}

function isIosDeviceSafe() {
  return typeof navigator !== 'undefined' && isIosDevice();
}

function isStandaloneSafe() {
  return typeof window !== 'undefined' && isInstalledPwa();
}
