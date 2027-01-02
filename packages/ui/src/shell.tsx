'use client';
import React, { useState } from 'react';
import { ChevronDown, Ellipsis, LogOut, X } from 'lucide-react';
import { cx, Logo } from './components';
import { WorkFormAssistant } from './work-assistant';
import {LoanActionCentre} from './loan-actions';
import { useLaunchStatus } from './launch-status';
import type { LaunchFeature, LaunchMode } from '@xtra/shared';

export interface NavItem {
  href: string;
  label: string;
  /** Shorter label for the phone tab bar (defaults to the first word of `label`). */
  short?: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
  exact?: boolean;
  group?: string;
  feature?: LaunchFeature;
}

type LinkLike = React.ComponentType<{ href: string; className?: string; children: React.ReactNode; onClick?: () => void }>;

/**
 * Layout for the lender portal, affiliate portal and back office: a sidebar on large screens; on phones
 * an app-style header and a bottom tab bar (first four sections + "More"), clear of the home indicator.
 */
export function AppShell({
  nav,
  pathname,
  Link,
  section,
  userName,
  userEmail,
  onLogout,
  footer,
  contentClassName,
  topBarClassName,
  topBarContent,
  switchApps = [],
  accountMenu = [],
  children,
}: {
  nav: NavItem[];
  pathname: string;
  Link: LinkLike;
  section: string;
  userName: string;
  userEmail?: string;
  onLogout: () => void;
  footer?: React.ReactNode;
  contentClassName?: string;
  topBarClassName?: string;
  topBarContent?: React.ReactNode;
  switchApps?: { label: string; href: string; current?: boolean }[];
  accountMenu?: { label: string; href: string }[];
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [expanded, setExpanded] = useState<{ pathname: string; group: string }>();
  const launch = useLaunchStatus();
  const modeFor = (item: NavItem): LaunchMode => item.feature ? launch?.[item.feature] ?? 'LIVE' : 'LIVE';
  const visibleNav = nav.filter(item => modeFor(item) !== 'HIDDEN');
  const isActive = (n: NavItem) => (n.exact ? pathname === n.href : pathname === n.href || pathname.startsWith(n.href + '/'));
  // Phone tab bar: up to five sections fit; beyond that, four tabs plus "More".
  const grouped = visibleNav.some(item => item.group);
  const groups = [...new Set(visibleNav.flatMap(item => item.group ? [item.group] : []))];
  const activeRoute = nav.find(isActive);
  const activeGroup = expanded?.pathname === pathname ? expanded.group : visibleNav.find(isActive)?.group;
  const tabs = grouped ? visibleNav.filter(item => !item.group) : visibleNav.length <= 5 ? visibleNav : visibleNav.slice(0, 4);
  const more = grouped ? visibleNav.filter(item => item.group) : visibleNav.length <= 5 ? [] : visibleNav.slice(4);
  const moreBadge = more.reduce((sum, n) => sum + (n.badge ?? 0), 0);
  const blockedMode = activeRoute ? modeFor(activeRoute) : 'LIVE';
  const initials =
    userName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase())
      .join('') || '•';

  const renderLinks = (items: NavItem[], mobile: boolean) => items.map((n) => {
    const mode = modeFor(n);
    const className = cx(
      'flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition',
      mobile ? (isActive(n) ? 'bg-brand-soft text-brand-purple' : 'text-ink hover:bg-surface')
        : (isActive(n) ? 'bg-brand-orange text-[#1b1030] shadow-sm' : 'text-white/90 hover:bg-white/10'),
      mode !== 'LIVE' && 'opacity-70',
    );
    const content = <><n.icon className="h-4 w-4 shrink-0" /><span className="flex-1">{n.label}</span>{mode !== 'LIVE' && <span className={cx('rounded-full px-1.5 py-0.5 text-[9px] font-bold', mobile ? 'bg-amber-100 text-amber-900' : 'bg-white/15 text-white')}>{mode === 'MAINTENANCE' ? 'Paused' : 'Soon'}</span>}{n.badge ? <span className="rounded-full bg-brand px-1.5 text-xs font-bold text-white">{n.badge}</span> : null}</>;
    return mode === 'LIVE' ? <Link key={n.href} href={n.href} onClick={() => setOpen(false)} className={className}>{content}</Link> : <div key={n.href} aria-disabled="true" title={mode === 'MAINTENANCE' ? 'Temporarily unavailable' : 'Coming soon'} className={className}>{content}</div>;
  });
  const renderGroups = (mobile: boolean) => groups.map(group => {
    const items = visibleNav.filter(item => item.group === group);
    const badge = items.reduce((sum, item) => sum + (item.badge ?? 0), 0);
    const expandedGroup = activeGroup === group;
    return <div key={group}>
      <button type="button" aria-expanded={expandedGroup}
        onClick={() => setExpanded({ pathname, group: expandedGroup ? '' : group })}
        className={cx('flex min-h-11 w-full items-center gap-2 rounded-xl px-3 text-left text-sm font-semibold',
          mobile ? 'text-ink hover:bg-surface' : 'text-white hover:bg-white/10')}>
        <span className="flex-1">{group}</span>
        {badge > 0 && <span className="rounded-full bg-brand px-1.5 text-xs font-bold text-white">{badge}</span>}
        <ChevronDown className={cx('h-4 w-4', expandedGroup && 'rotate-180')} />
      </button>
      {expandedGroup && <div className="border-l border-current/15 pl-2">{renderLinks(items, mobile)}</div>}
    </div>;
  });
  const links = (
      <nav aria-label="Workspace navigation" className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto overscroll-contain pb-2">
      {renderLinks(grouped ? tabs : visibleNav, false)}
      {grouped && renderGroups(false)}
    </nav>
  );

  const side = (
    <div className="flex h-full flex-col bg-gradient-to-b from-[#1b1030] via-[#2b1742] to-[#1b1030] px-3 py-4">
      <div className="mb-6 px-2">
        <Logo light />
        <div className="mt-1 text-xs font-medium uppercase tracking-wider text-white/90">{section}</div>
      </div>
      {links}
      <div className="mt-auto space-y-3 px-2 pt-6">
        {footer}
        {accountMenu.length === 0 && <div className="border-t border-white/10 pt-3">
          <div className="truncate text-sm font-medium text-white">{userName}</div>
          {userEmail && <div className="truncate text-xs text-white/90">{userEmail}</div>}
          <button onClick={onLogout} className="mt-2 inline-flex items-center gap-2 text-xs font-medium text-white/90 hover:text-white">
            <LogOut className="h-3.5 w-3.5" /> Sign out
          </button>
        </div>}
      </div>
    </div>
  );

  return (
    <div className="xc-app-theme min-h-screen">
      <aside className="fixed inset-y-0 left-0 hidden w-60 lg:block">{side}</aside>
      <header className="xc-brand-banner safe-pt sticky top-0 z-30 lg:hidden">
        <div className="flex items-center justify-between gap-3 px-4 py-2.5">
          <div className="min-w-0">
            <Logo light size={26} />
            <div className="mt-0.5 truncate text-[10px] font-semibold uppercase tracking-wider text-white/90">{section}</div>
          </div>
          <button
            onClick={() => accountMenu.length ? setAccountOpen(value => !value) : setOpen(true)}
            className="pressable grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-purple text-xs font-bold text-white"
            aria-label="Account and more"
          >
            {initials}
          </button>
        </div>
      </header>
      {(tabs.length > 1 || more.length > 0) && (
        <nav aria-label={section} className="safe-pb fixed inset-x-0 bottom-0 z-30 border-t border-line/70 bg-white/95 backdrop-blur-md lg:hidden">
          <div className="mx-auto grid max-w-lg" style={{ gridTemplateColumns: `repeat(${tabs.length + (more.length ? 1 : 0)}, minmax(0, 1fr))` }}>
            {tabs.map((n) => {
              const disabled = modeFor(n) !== 'LIVE';
              const item = <><span className={cx('grid h-7 w-12 place-items-center rounded-full', isActive(n) && 'bg-brand-soft')}><n.icon className={cx('h-5 w-5', isActive(n) && 'text-brand')} /></span><span className="max-w-full truncate px-1">{disabled ? 'Soon' : n.short ?? n.label.split(' ')[0]}</span>{n.badge ? <span className="absolute right-[18%] top-1 min-w-4 rounded-full bg-brand px-1 text-center text-[10px] font-bold leading-4 text-white">{n.badge}</span> : null}</>;
              const className = cx('pressable relative flex flex-col items-center gap-1 pt-2 pb-1.5 text-[11px] font-semibold', isActive(n) ? 'text-ink' : 'text-muted', disabled && 'opacity-60');
              return disabled ? <span key={n.href} aria-disabled="true" title={modeFor(n) === 'MAINTENANCE' ? 'Temporarily unavailable' : 'Coming soon'} className={className}>{item}</span> : <Link key={n.href} href={n.href} className={className}>{item}</Link>;
            })}
            {more.length > 0 && (
              <button onClick={() => setOpen(true)} className={cx('pressable relative flex flex-col items-center gap-1 pt-2 pb-1.5 text-[11px] font-semibold', more.some(isActive) ? 'text-ink' : 'text-muted')}>
                <span className={cx('grid h-7 w-12 place-items-center rounded-full', more.some(isActive) && 'bg-brand-soft')}>
                  <Ellipsis className={cx('h-5 w-5', more.some(isActive) && 'text-brand')} />
                </span>
                More
                {moreBadge ? <span className="absolute right-[18%] top-1 min-w-4 rounded-full bg-brand px-1 text-center text-[10px] font-bold leading-4 text-white">{moreBadge}</span> : null}
              </button>
            )}
          </div>
        </nav>
      )}
      {open && (
        <div className="fixed inset-0 z-50 flex items-end bg-ink/50 animate-fade-in lg:hidden" onClick={() => setOpen(false)}>
          <div role="dialog" aria-modal aria-label="Menu" onClick={(e) => e.stopPropagation()} className="safe-pb max-h-[85dvh] w-full overflow-y-auto rounded-t-[24px] bg-white animate-sheet-up">
            <div className="mx-auto mt-2.5 h-1.5 w-10 rounded-full bg-line" />
            <div className="flex items-center gap-3 border-b border-line px-5 py-4">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand-purple text-sm font-bold text-white">{initials}</span>
              <div className="min-w-0 flex-1">
                <div className="truncate font-bold">{userName}</div>
                {userEmail && <div className="truncate text-xs text-muted">{userEmail}</div>}
              </div>
              <button onClick={() => setOpen(false)} className="grid h-9 w-9 place-items-center rounded-full text-muted" aria-label="Close menu">
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="grid gap-1 p-3">
              {grouped ? renderGroups(true) : renderLinks(tabs.length > 1 ? more : visibleNav, true)}
            </nav>
            {footer && <div className="px-5 pb-2 text-sm">{footer}</div>}
            {switchApps.length > 0 && <div className="border-t border-line px-3 py-3"><div className="mb-2 px-2 text-[10px] font-bold uppercase tracking-[.16em] text-muted">Switch workspace</div><div className="grid gap-1">{switchApps.map(app => <Link key={app.href} href={app.href} onClick={() => setOpen(false)} className={cx('pressable flex min-h-11 items-center justify-between rounded-xl px-3 text-sm font-semibold', app.current ? 'bg-brand-soft text-brand-purple' : 'text-ink hover:bg-surface')}>{app.label}{app.current && <span className="text-[10px] uppercase tracking-wider">Current</span>}</Link>)}</div></div>}
            {accountMenu.length === 0 && <div className="px-3 pb-4">
              <button onClick={onLogout} className="pressable flex min-h-12 w-full items-center gap-3 rounded-2xl px-3 text-sm font-semibold text-red-600">
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-red-50"><LogOut className="h-5 w-5" /></span> Sign out
              </button>
            </div>}
          </div>
        </div>
      )}
      <main className={cx('min-w-0 lg:pl-60', nav.length > 1 && 'pb-[calc(4.5rem+env(safe-area-inset-bottom,0px))] lg:pb-0')}>
        <header className={cx('sticky top-0 z-30 flex items-center justify-between gap-2 border-b border-white/10 bg-gradient-to-r from-[#1b1030] via-[#5c2394] to-[#a617d3] px-4 py-2 text-white [&_button]:border-white/20 [&_button]:bg-white/10 [&_button]:text-white', topBarClassName)}>{topBarContent ?? <div className="hidden text-sm font-bold text-white/90 lg:block">{section}</div>}<div className="ml-auto flex items-center gap-2">{switchApps.length > 0 && <div className="hidden items-center gap-1.5 sm:flex">{switchApps.filter(x => !x.current).map(app => <Link key={app.href} href={app.href} className="rounded-full border border-white/30 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20">{app.label}</Link>)}</div>}<WorkFormAssistant pathname={pathname}/><LoanActionCentre/>{accountMenu.length > 0 && <button type="button" aria-label="Open account menu" aria-expanded={accountOpen} onClick={() => setAccountOpen(value => !value)} className="hidden items-center gap-1 rounded-full border border-white/30 px-1.5 py-1 lg:flex"><span className="grid h-8 w-8 place-items-center rounded-full bg-white text-xs font-bold text-[#5c2394]">{initials}</span><ChevronDown className="h-4 w-4" /></button>}</div></header>
        {accountOpen && accountMenu.length > 0 && <><button type="button" aria-label="Close account menu" className="fixed inset-0 z-30 cursor-default bg-transparent" onClick={() => setAccountOpen(false)} /><div role="menu" aria-label="Account" className="fixed right-3 top-[calc(env(safe-area-inset-top,0px)+3.6rem)] z-40 w-64 rounded-2xl border border-line bg-white p-2 text-ink shadow-xl lg:right-5 lg:top-14"><div className="border-b border-line px-3 py-2"><strong className="block truncate text-sm">{userName}</strong>{userEmail && <span className="block truncate text-xs text-muted">{userEmail}</span>}</div>{accountMenu.map(item => <Link key={item.href} href={item.href} onClick={() => setAccountOpen(false)} className="block rounded-xl px-3 py-2.5 text-sm font-medium hover:bg-surface">{item.label}</Link>)}{switchApps.filter(item => !item.current).map(item => <Link key={item.href} href={item.href} onClick={() => setAccountOpen(false)} className="block rounded-xl px-3 py-2.5 text-sm font-medium hover:bg-surface">Open {item.label}</Link>)}<button type="button" onClick={() => { setAccountOpen(false); onLogout(); }} className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-sm font-semibold text-red-600 hover:bg-red-50"><LogOut size={16} /> Log out</button></div></>}
        <div className={cx('mx-auto w-full min-w-0 max-w-6xl px-4 py-6 sm:px-6 lg:py-8', contentClassName)}>{blockedMode !== 'LIVE' ? <div className="mx-auto max-w-lg rounded-2xl border border-amber-200 bg-white p-6 text-center shadow-sm"><div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-amber-50 text-amber-700"><Ellipsis className="h-6 w-6" /></div><h1 className="mt-3 text-lg font-black text-ink">{blockedMode === 'MAINTENANCE' ? 'Temporarily unavailable' : blockedMode === 'HIDDEN' ? 'Not available' : 'Coming soon'}</h1><p className="mt-1 text-sm text-muted">{activeRoute?.label} is not available right now.</p></div> : children}</div>
      </main>
    </div>
  );
}
