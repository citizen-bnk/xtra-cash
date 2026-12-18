'use client';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, XtraClient, type Me, type Tokens } from '@xtra/shared';

interface AuthState {
  client: XtraClient;
  me: Me | null;
  loading: boolean;
  refreshMe: () => Promise<Me | null>;
  logout: () => Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);

function localTokenStore(key: string) {
  return {
    get(): Tokens | null {
      try {
        const raw = localStorage.getItem(key);
        return raw ? (JSON.parse(raw) as Tokens) : null;
      } catch {
        return null;
      }
    },
    set(t: Tokens | null) {
      try {
        if (t) localStorage.setItem(key, JSON.stringify(t));
        else localStorage.removeItem(key);
      } catch {
        /* storage unavailable */
      }
    },
  };
}

export function ApiProvider({ baseUrl, storageKey, children }: { baseUrl: string; storageKey: string; children: React.ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const authVersion = useRef(0);
  const [recovery,setRecovery]=useState<{message:string;kind:string;label:string;href?:string}|null>(null);
  const client = useMemo(
    () => new XtraClient({ baseUrl, cookieSession: true, tokens: { get: () => null, set: () => undefined }, onUnauthorized: () => setMe(null), onError: (error,method) => {
      const action=(error.details as {recovery?:{kind?:string;label?:string;href?:string}}|undefined)?.recovery;
      if (!action || (method==='GET' && action.kind!=='navigate' && error.status!==0 && error.status<500)) return;
      setRecovery({message:error.message,kind:action.kind??'review',label:action.label??'Review details',href:action.href});
    } }),
    [baseUrl, storageKey],
  );

  const refreshMe = useCallback(async () => {
    const version = ++authVersion.current;
    localTokenStore(storageKey).set(null);
    try {
      const m = await client.auth.me();
      if (version === authVersion.current) setMe(m);
      return m;
    } catch {
      if (version === authVersion.current) setMe(null);
      return null;
    } finally {
      if (version === authVersion.current) setLoading(false);
    }
  }, [client, storageKey]);

  useEffect(() => {
    refreshMe();
  }, [refreshMe]);

  // Cookies are shared between tabs. Reload on an identity change so all
  // account-specific data and forms are discarded together.
  useEffect(() => {
    if (loading) return;
    let active = true, checking = false;
    const check = async () => {
      if (document.hidden || checking) return;
      checking = true;
      try {
        const current = await client.auth.me();
        if (active && current.id !== me?.id) window.location.reload();
      } catch (e) {
        if (active && me && e instanceof ApiError && e.status === 401) window.location.reload();
      } finally { checking = false; }
    };
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('pageshow', check);
    return () => {
      active = false;
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('pageshow', check);
    };
  }, [client, loading, me?.id]);

  const logout = useCallback(async () => {
    authVersion.current++;
    await client.auth.logout();
    setMe(null);
  }, [client]);

  return <Ctx.Provider value={{ client, me, loading, refreshMe, logout }}>{children}
    {recovery && <div role="alert" className="fixed bottom-20 right-4 z-[110] w-[min(92vw,25rem)] rounded-2xl border border-amber-200 bg-white p-4 text-sm text-ink shadow-xl">
      <p className="font-semibold">{recovery.message}</p>
      <div className="mt-3 flex items-center gap-3">
        {recovery.kind==='navigate' && recovery.href && /^\/(?!\/)[a-zA-Z0-9/#?=&_-]+$/.test(recovery.href)
          ? <a className="rounded-lg bg-brand-purple px-3 py-2 font-semibold text-white" href={recovery.href} onClick={()=>setRecovery(null)}>{recovery.label}</a>
          : <button className="rounded-lg bg-brand-purple px-3 py-2 font-semibold text-white" onClick={()=>{setRecovery(null); if(recovery.kind==='retry') window.location.reload(); else window.scrollTo({top:0,behavior:'smooth'});}}>{recovery.label}</button>}
        <button className="px-2 py-2 font-semibold text-muted" onClick={()=>setRecovery(null)}>Close</button>
      </div>
    </div>}
  </Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth must be used inside <ApiProvider>');
  return v;
}

export function useClient() {
  return useAuth().client;
}

/** Tiny data hook: runs `fn` on mount / when deps change and exposes reload. */
export function useApi<T>(fn: (c: XtraClient) => Promise<T>, deps: unknown[] = []) {
  const client = useClient();
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const requestVersion = useRef(0);

  const reload = useCallback(async () => {
    const version = ++requestVersion.current;
    setLoading(true);
    try {
      const d = await fnRef.current(client);
      if (version === requestVersion.current) {
        setData(d);
        setError(null);
      }
      return d;
    } catch (e) {
      if (version === requestVersion.current) setError(errorMessage(e));
    } finally {
      if (version === requestVersion.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, ...deps]);

  useEffect(() => {
    reload();
    return () => { requestVersion.current++; };
  }, [reload]);

  return { data, error, loading, reload, setData };
}

/** Wraps an async action with loading + error state. */
export function useAction<A extends unknown[], R>(fn: (...args: A) => Promise<R>) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(
    async (...args: A): Promise<R | undefined> => {
      setLoading(true);
      setError(null);
      try {
        return await fn(...args);
      } catch (e) {
        setError(errorMessage(e));
        return undefined;
      } finally {
        setLoading(false);
      }
    },
    [fn],
  );
  return { run, loading, error, setError };
}

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof TypeError) return 'Cannot reach XTRA-CASH servers. Check your connection.';
  return (e as Error)?.message ?? 'Something went wrong';
}

// ---------- toasts
type Toast = { id: number; text: string; tone: 'ok' | 'err' };
const ToastCtx = createContext<(text: string, tone?: 'ok' | 'err') => void>(() => {});

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((text: string, tone: 'ok' | 'err' = 'ok') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed left-1/2 top-[calc(env(safe-area-inset-top,0px)+0.75rem)] z-[80] flex w-[min(92vw,26rem)] -translate-x-1/2 flex-col items-center gap-2 sm:bottom-4 sm:top-auto">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto animate-fade-in rounded-xl px-4 py-2.5 text-center text-sm font-medium shadow-lg ${t.tone === 'ok' ? 'bg-ink text-white' : 'bg-red-600 text-white'}`}
          >
            {t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export const useToast = () => useContext(ToastCtx);
