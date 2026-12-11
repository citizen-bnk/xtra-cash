"use client";
import { useEffect, useState } from "react";
import { Bell, CalendarDays, CheckCheck, ChevronDown, Search } from "lucide-react";
import { useApi, useAuth } from "./api";
import {
  Alert,
  Button,
  Modal,
} from "./components";
import {
  PersonalSettlementView,
  WalletTransferView,
} from "./personal-settlement";
type Notification = {
  key: string;
  url?: string;
  applicationId: string;
  title: string;
  description: string;
  cta: string;
  kind: string;
  owner: string;
  read: boolean;
  createdAt: string;
};
type RestaurantNotification = { id: string; kind: 'BILL_FUNDED' | 'BILL_SETTLED'; created_at: string; read_at: string | null; share_token: string; merchant_name: string; bill_reference: string };
type DisplayNotification = { key: string; title: string; description: string; cta: string; read: boolean; createdAt: string; owner: string; kind: string; applicationId: string; url?: string; restaurantId?: string; shareToken?: string };
type NotificationTab = 'recent' | 'older' | 'all';

function weekStart(date: Date) {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = (start.getDay() + 6) % 7;
  start.setDate(start.getDate() - day);
  return start;
}
function dateLabel(date: Date) { return new Intl.DateTimeFormat('en-ZA', { day: 'numeric', month: 'short' }).format(date); }
function groupNotifications<T extends { createdAt: string }>(items: T[], keyFor: (date: Date) => string) {
  const groups = new Map<string, { date: Date; items: T[] }>();
  for (const item of items) {
    const date = new Date(item.createdAt);
    const key = keyFor(date);
    const group = groups.get(key) ?? { date, items: [] };
    group.items.push(item);
    groups.set(key, group);
  }
  return [...groups.entries()].sort((a, b) => b[1].date.getTime() - a[1].date.getTime());
}
export function LoanActionCentre({ variant = "default" }: { variant?: "default" | "immersive" }) {
  const { client, me } = useAuth(),
    data = useApi(
      (c) =>
        c.request<{ notifications: Notification[]; delivery: string }>(
          "GET",
          "/loan-operations/notifications",
        ),
      [me?.id],
    );
  const restaurant = useApi((c) => me?.roles.includes('CONSUMER') ? c.request<RestaurantNotification[]>('GET', '/me/restaurant-notifications') : Promise.resolve([]), [me?.id]);
  const [pushMessage, setPushMessage] = useState("");
  async function enablePush() {
    try {
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window))
        throw new Error('This browser does not support device alerts.');
      if (await Notification.requestPermission() !== 'granted') throw new Error('Allow notifications in your browser settings.');
      const config = await client.request<{vapidPublicKey: string | null}>('GET','/notifications/configuration');
      if (!config.vapidPublicKey) throw new Error('Device alerts are awaiting activation.');
      const registration = await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
      const raw = atob(config.vapidPublicKey.replace(/-/g,'+').replace(/_/g,'/'));
      const subscription = await registration.pushManager.getSubscription() ?? await registration.pushManager.subscribe({
        userVisibleOnly:true, applicationServerKey:Uint8Array.from(raw,c => c.charCodeAt(0)),
      });
      const {endpoint,keys} = subscription.toJSON();
      await client.request('POST','/notifications/devices',{endpoint,keys});
      setPushMessage('Device alerts enabled.');
    } catch (error) {
      setPushMessage(error instanceof Error ? error.message : 'Could not enable device alerts.');
    }
  }
  const [bellOpen, setBellOpen] = useState(false),
    [active, setActive] = useState<Notification | null>(null),
    [notice, setNotice] = useState(""),
    [tab, setTab] = useState<NotificationTab>('recent'),
    [search, setSearch] = useState(''),
    [markingAll, setMarkingAll] = useState(false);
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") { data.reload(); restaurant.reload(); }
    }, 10000);
    const refresh = () => { data.reload(); restaurant.reload(); };
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [data.reload, restaurant.reload]);
  const reviewer = !!me?.roles.some(
      (r) => r === "ADMIN" || r === "SUPER_ADMIN" || r === "LENDER",
    ),
    notifications: DisplayNotification[] = [
      ...(data.data?.notifications ?? []).map(n => ({ ...n, createdAt: n.createdAt || new Date().toISOString() })),
      ...(restaurant.data ?? []).map(n => ({ key: `restaurant:${n.id}`, applicationId: n.id, kind: 'RESTAURANT', owner: 'You', createdAt: n.created_at, read: !!n.read_at,
        title: n.kind === 'BILL_FUNDED' ? 'Everyone has funded the table bill' : 'Restaurant bill settled',
        description: `${n.merchant_name} · ${n.bill_reference}. View your paid items and receipt.`, cta: 'Open shared bill', restaurantId: n.id, shareToken: n.share_token })),
    ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    unread = notifications.filter(n => !n.read).length;
  async function act(n: Notification) {
    if (n.url) {
      await client.request('POST', '/loan-operations/notifications/read', { key: n.key }).catch(() => undefined);
      window.location.assign(n.url);
      return;
    }
    if (!['VAULT', 'OFFERS', 'GUARANTEE'].includes(n.kind)) setActive(n);
    try {
      await client.request("POST", "/loan-operations/notifications/read", {
        key: n.key,
      });
      data.reload();
      if (n.kind === 'VAULT') { window.location.assign('/app/data-vault'); return; }
      if (n.kind === 'OFFERS') { window.location.assign('/app/bnpl'); return; }
      if (n.kind === 'GUARANTEE') { window.location.assign('/app/guarantees'); return; }
    } catch {
      setNotice(
        "The task may have changed. Refresh notifications before acting.",
      );
    }
  }
  async function markAllRead() {
    if (markingAll) return;
    setMarkingAll(true); setNotice('');
    try {
      await client.request('POST', '/loan-operations/notifications/read-all', {});
      if (me?.roles.includes('CONSUMER')) await client.request('POST', '/me/restaurant-notifications/read-all', {});
      await Promise.all([data.reload(), restaurant.reload()]);
      setNotice('All notifications marked as read.');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not mark notifications as read.');
    } finally { setMarkingAll(false); }
  }
  async function openNotification(n: DisplayNotification) {
    setBellOpen(false);
    if (n.restaurantId) {
      await client.request('POST', `/me/restaurant-notifications/${n.restaurantId}/read`, {}).catch(() => undefined);
      window.location.assign(`/scanqr/?table=${n.shareToken}`);
      return;
    }
    const source = data.data?.notifications.find(item => item.key === n.key);
    if (source) await act(source);
  }
  const cutoff = Date.now() - 5 * 24 * 60 * 60 * 1000;
  const tabItems = notifications.filter(n => tab === 'all' || (tab === 'recent' ? new Date(n.createdAt).getTime() >= cutoff : new Date(n.createdAt).getTime() < cutoff));
  const visibleItems = tab === 'all' && search.trim()
    ? tabItems.filter(n => `${n.title} ${n.description} ${n.owner} ${n.kind}`.toLowerCase().includes(search.trim().toLowerCase()))
    : tabItems;
  const renderNotification = (n: DisplayNotification) => <article key={n.key} className={`rounded-xl border px-3 py-2.5 ${n.read ? 'border-line bg-white' : 'border-[#d9b9ef] bg-[#fbf6ff]'}`}>
    <div className="flex items-start gap-2"><span className={`mt-1 h-2 w-2 shrink-0 rounded-full ${n.read ? 'bg-[#d7cbdc]' : 'bg-[#8b00d1]'}`} /><div className="min-w-0 flex-1"><div className="flex items-start justify-between gap-2"><strong className="text-sm leading-snug">{n.title}</strong><time className="shrink-0 text-[10px] text-muted">{new Date(n.createdAt).toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' })}</time></div><p className="mt-0.5 line-clamp-2 text-xs text-muted">{n.description}</p><div className="mt-2 flex items-center justify-between gap-2"><span className="text-[10px] text-muted">{n.owner}</span><button type="button" onClick={() => void openNotification(n)} className="shrink-0 rounded-full bg-gradient-to-r from-[#7500bb] to-[#c018a8] px-3 py-1.5 text-[11px] font-bold text-white">{n.cta || 'Open'}</button></div></div></div>
  </article>;
  const dayGroups = groupNotifications(visibleItems, date => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`);
  const monthGroups = groupNotifications(visibleItems, date => `${date.getFullYear()}-${date.getMonth()}`);
  return (
    <section
      className="inline-flex"
      aria-label="Loan tasks and notifications"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="hidden">
          <h2 className="font-bold">Your next actions</h2>
          <p className="text-sm text-muted">
            {data.data?.notifications.length
              ? `${data.data.notifications.length} current tasks · ${unread} unread`
              : "No loan action is waiting for you."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}
            title="Notifications"
            onClick={() => {
              setBellOpen(true);
              data.reload();
              restaurant.reload();
            }}
            className={`relative grid h-10 w-10 place-items-center rounded-xl border focus:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${variant === "immersive" ? "border-white/20 bg-white/10 text-white hover:bg-white/20" : "border-line bg-white text-ink hover:bg-surface focus-visible:ring-brand-purple/60"}`}
          >
            <Bell className="h-5 w-5" />
            {unread > 0 && (
              <span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-brand px-1 text-center text-[11px] font-bold leading-5 text-white">
                {unread > 99 ? "99+" : unread}
              </span>
            )}
          </button>
        </div>
      </div>
      <Modal
        open={bellOpen}
        title="Notifications"
        onClose={() => {
          setBellOpen(false);
          data.reload();
          restaurant.reload();
        }}
      >
        {data.error && <Alert tone="red">{data.error}</Alert>}
        {restaurant.error && me?.roles.includes('CONSUMER') && <Alert tone="amber">Restaurant notifications are temporarily unavailable.</Alert>}
        {notice && <Alert tone="amber">{notice}</Alert>}
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-muted">{unread ? `${unread} unread` : 'You’re all caught up'}</span>
          <div className="flex items-center gap-2">
            {unread > 0 && <button type="button" disabled={markingAll} onClick={() => void markAllRead()} className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[#e5d4ef] px-3 text-xs font-bold text-[#7100ad] disabled:opacity-50"><CheckCheck size={15} />{markingAll ? 'Saving…' : 'Mark all read'}</button>}
            <button type="button" onClick={() => void enablePush()} className="min-h-9 rounded-full bg-[#f6effa] px-3 text-xs font-bold text-[#7100ad]">Enable alerts</button>
          </div>
        </div>
        {pushMessage && <p role="status" className="mb-2 text-xs text-muted">{pushMessage}</p>}
        <div role="tablist" aria-label="Notification views" className="grid grid-cols-3 rounded-xl bg-[#f5eff9] p-1">
          {(['recent', 'older', 'all'] as const).map(view => {
            const count = view === 'recent' ? notifications.filter(n => new Date(n.createdAt).getTime() >= cutoff).length : view === 'older' ? notifications.filter(n => new Date(n.createdAt).getTime() < cutoff).length : notifications.length;
            return <button key={view} type="button" role="tab" aria-selected={tab === view} onClick={() => setTab(view)} className={`rounded-lg px-2 py-2 text-xs font-bold capitalize ${tab === view ? 'bg-white text-[#5c2394] shadow-sm' : 'text-muted'}`}>{view}<span className="ml-1 opacity-70">{count}</span></button>;
          })}
        </div>
        {tab === 'all' && <label className="my-3 flex h-10 items-center gap-2 rounded-xl border border-[#e5d4ef] bg-white px-3 text-muted"><Search size={16} /><input aria-label="Search all notifications" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search notifications" className="min-w-0 flex-1 bg-transparent text-sm text-ink outline-none" /></label>}
        <div className="mt-3 max-h-[58dvh] space-y-3 overflow-y-auto pr-1">
          {!visibleItems.length && <p className="rounded-xl bg-[#f8f3fb] p-4 text-center text-sm text-muted">{search && tab === 'all' ? 'No notifications match your search.' : tab === 'recent' ? 'No recent notifications.' : tab === 'older' ? 'No older notifications.' : 'No notifications yet.'}</p>}
          {tab !== 'all' && dayGroups.map(([, group]) => {
            const today = new Date(); today.setHours(0, 0, 0, 0);
            const yesterday = new Date(today); yesterday.setDate(today.getDate() - 1);
            const date = new Date(group.date); date.setHours(0, 0, 0, 0);
            const label = date.getTime() === today.getTime() ? 'Today' : date.getTime() === yesterday.getTime() ? 'Yesterday' : new Intl.DateTimeFormat('en-ZA', { weekday: 'long', day: 'numeric', month: 'short' }).format(date);
            return <section key={group.date.toISOString()}><h3 className="mb-1.5 flex items-center gap-1.5 px-1 text-[11px] font-extrabold uppercase tracking-wide text-[#7100ad]"><CalendarDays size={13} />{label}</h3><div className="space-y-2">{group.items.map(renderNotification)}</div></section>;
          })}
          {tab === 'all' && monthGroups.map(([monthKey, month], monthIndex) => {
            const first = new Date(month.date.getFullYear(), month.date.getMonth(), 1);
            const last = new Date(month.date.getFullYear(), month.date.getMonth() + 1, 0);
            const weeks = groupNotifications(month.items, date => weekStart(date).toISOString().slice(0, 10));
            return <details key={monthKey} open={monthIndex === 0} className="rounded-xl border border-[#e9def0] bg-white">
              <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-3 text-sm font-extrabold text-[#42145f]"><ChevronDown size={16} className="text-[#7100ad]" />{new Intl.DateTimeFormat('en-ZA', { month: 'long', year: 'numeric' }).format(month.date)}<span className="ml-auto text-[10px] font-medium text-muted">{dateLabel(first)} – {dateLabel(last)} · {month.items.length}</span></summary>
              <div className="space-y-2 px-2 pb-2">{weeks.map(([weekKey, week]) => {
                const start = weekStart(week.date); const end = new Date(start); end.setDate(start.getDate() + 6);
                return <details key={weekKey} className="rounded-lg bg-[#f8f3fb] p-2">
                  <summary className="mb-2 flex cursor-pointer list-none items-center gap-1.5 text-xs font-bold text-[#5c2394]"><ChevronDown size={14} />{dateLabel(start)} – {dateLabel(end)}<span className="ml-auto text-[10px] text-muted">{week.items.length}</span></summary>
                  <div className="space-y-2">{week.items.map(renderNotification)}</div>
                </details>;
              })}</div>
            </details>;
          })}
        </div>
      </Modal>
      <Modal
        open={!!active}
        title={active?.title ?? "Loan task"}
        onClose={() => {
          setActive(null);
          data.reload();
        }}
      >
        {active?.kind === "WALLET" ? (
          <WalletTransferView />
        ) : (
          active && (
            <PersonalSettlementView
              key={active.applicationId}
              applicationId={active.applicationId}
              reviewer={reviewer}
            />
          )
        )}
      </Modal>
    </section>
  );
}
