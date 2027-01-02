'use client';
import { useAuth } from './api';
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUpRight, ChevronDown, Loader2, X } from 'lucide-react';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

type Variant = 'primary' | 'accent' | 'secondary' | 'ghost' | 'danger';
const variants: Record<Variant, string> = {
  primary: 'bg-brand-purple text-white hover:bg-brand-violet',
  // Orange is reserved for calls to action. Ink text keeps it above 4.5:1 contrast.
  accent: 'bg-brand-orange text-ink shadow-sm hover:bg-brand-orange-dark',
  secondary: 'bg-white text-ink border border-line hover:bg-surface',
  ghost: 'text-ink hover:bg-black/5',
  danger: 'bg-red-600 text-white hover:bg-red-700',
};

export function Button({
  variant = 'primary',
  size = 'md',
  loading,
  className,
  children,
  disabled,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' | 'lg'; loading?: boolean }) {
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      className={cx(
        'inline-flex max-w-full shrink-0 items-center justify-center gap-2 whitespace-normal break-words rounded-xl font-semibold transition disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-purple/60',
        size === 'sm' ? 'min-h-8 px-3 py-1 text-sm' : size === 'lg' ? 'min-h-12 px-6 py-2 text-base' : 'min-h-10 px-4 py-2 text-sm',
        variants[variant],
        className,
      )}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
}

export function Card({ className, children, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div {...rest} className={cx('min-w-0 max-w-full rounded-2xl border border-line bg-white p-5 shadow-[0_2px_10px_rgba(92,35,148,0.08)]', className)}>
      {children}
    </div>
  );
}

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-ink">{label}</span>
      {children}
      {hint && !error && <span className="mt-1 block text-xs text-muted">{hint}</span>}
      {error && <span className="mt-1 block text-xs text-red-600">{error}</span>}
    </label>
  );
}

const inputCls =
  'w-full rounded-xl border border-line bg-white px-3 h-10 text-sm text-ink placeholder:text-muted/70 focus:border-brand-purple focus:outline-none focus:ring-2 focus:ring-brand-purple/25';

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(function Input(
  { className, ...rest },
  ref,
) {
  return <input ref={ref} {...rest} className={cx(inputCls, className)} />;
});

export function Select({ className, children, ...rest }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select {...rest} className={cx(inputCls, 'pr-8', className)}>
      {children}
    </select>
  );
}

export function Textarea({ className, ...rest }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...rest} className={cx(inputCls, 'h-auto py-2 min-h-20', className)} />;
}

/** Rand amount input that reports integer cents. */
export function MoneyInput({ cents, onCents, wholeRand = false, ...rest }: { cents: number | null; onCents: (c: number | null) => void; wholeRand?: boolean } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const [text, setText] = React.useState(cents == null ? '' : String(cents / 100));
  useEffect(() => {
    const current = text === '' ? null : Math.round(Number(text) * 100);
    if (current !== cents) setText(cents == null ? '' : String(cents / 100));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cents]);
  return (
    <div className="relative">
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted">R</span>
      <input
        inputMode={wholeRand ? 'numeric' : 'decimal'}
        {...rest}
        value={text}
        onChange={(e) => {
          const v = e.target.value.replace(wholeRand ? /\D/g : /[^0-9.]/g, '');
          setText(v);
          onCents(v === '' || isNaN(Number(v)) ? null : Math.round(Number(v) * 100));
        }}
        className={cx(inputCls, 'pl-7')}
      />
    </div>
  );
}

const tones = {
  gray: 'bg-slate-100 text-slate-700',
  green: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15',
  amber: 'bg-amber-50 text-amber-800 ring-1 ring-amber-600/20',
  red: 'bg-red-50 text-red-700 ring-1 ring-red-600/15',
  blue: 'bg-sky-50 text-sky-700 ring-1 ring-sky-600/15',
  brand: 'bg-brand-soft text-brand-dark',
};
export type Tone = keyof typeof tones;

export function Badge({ tone = 'gray', children, className }: { tone?: Tone; children: React.ReactNode; className?: string }) {
  return <span className={cx('inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold', tones[tone], className)}>{children}</span>;
}

const STATUS_TONES: Record<string, Tone> = {
  ACTIVE: 'green',
  APPROVED: 'green',
  VERIFIED: 'green',
  ACCREDITED: 'green',
  CONFIRMED: 'green',
  PAID: 'green',
  SETTLED: 'blue',
  ACCEPTED: 'green',
  PENDING: 'amber',
  SUBMITTED: 'amber',
  UNDER_REVIEW: 'amber',
  OFFERS_AVAILABLE: 'green',
  REQUESTED: 'amber',
  DUE: 'gray',
  UPLOADED: 'gray',
  DRAFT: 'gray',
  NOT_STARTED: 'gray',
  FROZEN: 'blue',
  IN_ARREARS: 'red',
  OVERDUE: 'red',
  DECLINED: 'red',
  REJECTED: 'red',
  SUSPENDED: 'red',
  DEFAULTED: 'red',
  CANCELLED: 'gray',
  REVERSED: 'gray',
};

export function StatusBadge({ status }: { status: string }) {
  return <Badge tone={STATUS_TONES[status] ?? 'gray'}>{status.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase())}</Badge>;
}

export function Stat({ label, value, sub, icon, href }: { label: string; value: React.ReactNode; sub?: React.ReactNode; icon?: React.ReactNode; href?: string }) {
  const content = (
    <Card className="p-4">
      <div className="flex items-center justify-between text-sm text-muted">
        <span>{label}</span>
        <span className="flex items-center gap-2">{icon}{href && <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5" />}</span>
      </div>
      <div className="font-display mt-1.5 text-2xl font-bold tracking-tight tabular-nums">{value}</div>
      {sub && <div className="mt-0.5 text-xs text-muted">{sub}</div>}
    </Card>
  );
  return href ? <a href={href} aria-label={`View ${label.toLowerCase()} details`} className="block rounded-2xl transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-purple">{content}</a> : content;
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0 max-w-full">
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

/** Compact, consistent record row for active workflow queues and searchable lists. */
export function RecordLine({ title, description, value, status, progress, actions }: {
  title: React.ReactNode;
  description?: React.ReactNode;
  value?: React.ReactNode;
  status?: string;
  progress?: number;
  actions?: React.ReactNode;
}) {
  const pct = progress == null ? null : Math.max(0, Math.min(100, progress));
  return <article className="flex min-h-14 min-w-0 items-center gap-2 border-b border-line px-3 py-2.5 last:border-0 sm:gap-3 sm:px-4">
    <div className="min-w-0 flex-1">
      <div className="flex min-w-0 items-center gap-2">
        <div className="min-w-0 flex-1 truncate text-sm font-semibold">{title}</div>
        {description && <div className="hidden max-w-[32%] truncate text-xs text-muted sm:block">{description}</div>}
      </div>
      {pct != null && <div className="mt-1.5 h-1 w-full max-w-52 overflow-hidden rounded-full bg-surface" role="progressbar" aria-label="Record progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><div className="h-full rounded-full bg-brand-purple transition-[width]" style={{ width: `${pct}%` }} /></div>}
    </div>
    {value != null && <div className="shrink-0 text-right text-xs font-bold tabular-nums sm:text-sm">{value}</div>}
    {status && <StatusBadge status={status} />}
    {actions && <div className="shrink-0">{actions}</div>}
  </article>;
}

export function Alert({ tone = 'amber', title, children }: { tone?: 'amber' | 'red' | 'green' | 'blue'; title?: string; children?: React.ReactNode }) {
  const map = {
    amber: 'bg-amber-50 border-amber-200 text-amber-900',
    red: 'bg-red-50 border-red-200 text-red-900',
    green: 'bg-emerald-50 border-emerald-200 text-emerald-900',
    blue: 'bg-sky-50 border-sky-200 text-sky-900',
  };
  return (
    <div className={cx('rounded-xl border px-4 py-3 text-sm', map[tone])}>
      {title && <div className="font-semibold">{title}</div>}
      {children && <div className={title ? 'mt-0.5' : ''}>{children}</div>}
    </div>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cx('h-5 w-5 animate-spin text-muted', className)} />;
}

export function Loading() {
  return (
    <div className="flex justify-center py-16">
      <Spinner />
    </div>
  );
}

export function Empty({ title, children, icon }: { title: string; children?: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-line bg-white px-6 py-12 text-center">
      {icon && <div className="mb-3 text-muted">{icon}</div>}
      <div className="font-semibold">{title}</div>
      {children && <div className="mt-1 max-w-sm text-sm text-muted">{children}</div>}
    </div>
  );
}

export interface Column<T> {
  header: string;
  cell: (row: T) => React.ReactNode;
  className?: string;
  align?: 'right';
}

export function Table<T>({ rows, columns, onRowClick, empty = 'Nothing here yet' }: { rows: T[]; columns: Column<T>[]; onRowClick?: (r: T) => void; empty?: string }) {
  const [expanded, setExpanded] = React.useState<Set<number>>(() => new Set());
  if (!rows.length) return <Empty title={empty} />;
  const primaryIndex = Math.max(0, columns.findIndex((c) => /applicant|customer|merchant|employer|lender|borrower|person|user|name|reference|offer|transaction|account|loan/i.test(c.header)));
  const amountIndex = columns.findIndex((c) => /amount|outstanding|balance|borrowed|revenue|net|total|value/i.test(c.header));
  const statusIndex = columns.findIndex((c) => /status|stage|state/i.test(c.header));
  const actionIndex = columns.findIndex((c) => /action/i.test(c.header));
  const compactIndices = new Set([primaryIndex, amountIndex, statusIndex, actionIndex].filter((i) => i >= 0));
  return (
    <div className="min-w-0 max-w-full overflow-hidden rounded-2xl border border-line bg-white">
      <div className="divide-y divide-line lg:hidden">
        {rows.map((row, i) => {
          const isExpanded = expanded.has(i);
          const toggle = () => setExpanded((current) => {
            const next = new Set(current);
            if (next.has(i)) next.delete(i); else next.add(i);
            return next;
          });
          return <article key={i} className="min-w-0">
            <div className="flex min-h-14 min-w-0 items-center gap-2 px-3 py-2.5">
              {onRowClick ? <button type="button" onClick={() => onRowClick(row)} className="min-w-0 flex-1 truncate text-left text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-purple">{columns[primaryIndex].cell(row)}</button> : <div className="min-w-0 flex-1 truncate text-sm font-semibold">{columns[primaryIndex].cell(row)}</div>}
              {amountIndex >= 0 && amountIndex !== primaryIndex && <div className="max-w-[38%] shrink text-right text-xs font-bold tabular-nums">{columns[amountIndex].cell(row)}</div>}
              {statusIndex >= 0 && statusIndex !== primaryIndex && <div className="max-w-[7rem] shrink-0 truncate">{columns[statusIndex].cell(row)}</div>}
              {actionIndex >= 0 && actionIndex !== primaryIndex && <div className="shrink-0">{columns[actionIndex].cell(row)}</div>}
              <button type="button" onClick={toggle} aria-expanded={isExpanded} aria-label={`${isExpanded ? 'Hide' : 'Show'} details for record ${i + 1}`} className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted hover:bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-purple">
                <ChevronDown className={`h-4 w-4 transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
              </button>
            </div>
            {isExpanded && <dl className="grid grid-cols-1 gap-x-4 gap-y-2 border-t border-line bg-surface/60 px-3 py-3 text-xs sm:grid-cols-2">
              {columns.map((column, columnIndex) => compactIndices.has(columnIndex) ? null : <div key={column.header} className="min-w-0">
                <dt className="mb-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted">{column.header}</dt>
                <dd className="min-w-0 break-words">{column.cell(row)}</dd>
              </div>)}
            </dl>}
          </article>;
        })}
      </div>
      <div role="region" aria-label="Scrollable table" tabIndex={0} className="hidden min-w-0 max-w-full overflow-x-auto focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-purple lg:block">
      <table className="xc-record-table w-full min-w-max text-sm">
        <thead>
          <tr className="border-b border-line bg-surface/60 text-left text-xs uppercase tracking-wide text-muted">
            {columns.map((c) => (
              <th key={c.header} className={cx('px-4 py-2.5 font-semibold whitespace-nowrap', c.align === 'right' && 'text-right', c.className)}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr
              key={i}
              onClick={onRowClick ? () => onRowClick(r) : undefined}
              className={cx('border-b border-line last:border-0', onRowClick && 'cursor-pointer hover:bg-surface/70')}
            >
              {columns.map((c) => (
                <td key={c.header} data-label={c.header} className={cx('whitespace-normal break-words px-4 py-3 align-middle', c.align === 'right' && 'text-right tabular-nums', c.className)}>
                  {c.cell(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </div>
  );
}

export function Modal({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode; footer?: React.ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open || typeof document === 'undefined') return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-0 animate-fade-in sm:items-center sm:p-4" onClick={onClose}>
      {/* Phones: a bottom sheet with a grab handle that clears the home indicator. */}
      <div role="dialog" aria-modal className="max-h-[92dvh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-[24px] bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] shadow-xl animate-sheet-up sm:rounded-2xl sm:pb-5" onClick={(e) => e.stopPropagation()}>
        <div className="mx-auto -mt-2 mb-3 h-1.5 w-10 rounded-full bg-line sm:hidden" />
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-bold">{title}</h2>
          <button onClick={onClose} className="rounded-lg p-1 text-muted hover:bg-surface" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>
        {children}
        {footer && <div className="mt-5 flex justify-end gap-2">{footer}</div>}
      </div>
      </div>, document.body
    );
}

/** Mobile-first bottom sheet for detail and action panels that should preserve the page context. */
export function BottomSheet({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode; footer?: React.ReactNode }) {
  const startY = React.useRef<number | null>(null);
  const [dragY, setDragY] = React.useState(0);
  useEffect(() => {
    if (!open) { setDragY(0); return; }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open || typeof document === 'undefined') return null;
  const begin = (event: React.TouchEvent) => {
    if (event.touches.length === 1) startY.current = event.touches[0].clientY;
  };
  const move = (event: React.TouchEvent) => {
    if (startY.current === null) return;
    const delta = event.touches[0].clientY - startY.current;
    if (delta > 0) setDragY(delta);
  };
  const end = () => {
    if (dragY > 88) onClose();
    startY.current = null;
    setDragY(0);
  };
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-ink/25 animate-fade-in" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} className="max-h-[78dvh] w-full max-w-xl overflow-hidden rounded-t-[26px] border border-white/70 bg-white shadow-2xl" onClick={e => e.stopPropagation()} style={{ transform: `translateY(${dragY}px)`, transition: startY.current === null ? 'transform 180ms ease-out' : 'none' }}>
        <div className="sticky top-0 z-10 bg-white/95 px-4 pb-2 pt-2 backdrop-blur">
          <button type="button" aria-label="Swipe down to close" className="mx-auto mb-2 block h-1.5 w-10 rounded-full bg-[#c7b8d2]" onTouchStart={begin} onTouchMove={move} onTouchEnd={end} />
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-extrabold text-[#32144e]">{title}</h2>
            <button type="button" onClick={onClose} aria-label="Close" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#f5eff9] text-[#5c2394]"><X size={18} /></button>
          </div>
        </div>
        <div className="max-h-[calc(78dvh-7rem)] overflow-y-auto overscroll-contain px-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] pt-2">{children}{footer && <div className="mt-4 flex justify-end gap-2">{footer}</div>}</div>
      </div>
    </div>, document.body,
  );
}

export function PasswordResetLink({ staff = false, email: initialEmail = '' }: { staff?: boolean; email?: string }) {
  const { client } = useAuth();
  const [open, setOpen] = React.useState(false);
  const [email, setEmail] = React.useState(initialEmail);
  const [challengeId, setChallengeId] = React.useState('');
  const [digits, setDigits] = React.useState(['', '', '', '', '', '']);
  const [password, setPassword] = React.useState('');
  const [confirm, setConfirm] = React.useState('');
  const [showPassword, setShowPassword] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState('');
  const [error, setError] = React.useState('');
  const digitRefs = React.useRef<Array<HTMLInputElement | null>>([]);
  async function start() {
    setBusy(true); setError('');
    try {
      const result = await client.request<{ challengeId: string }>('POST', '/auth/password-reset/start', { email: email.trim() });
      setChallengeId(result.challengeId); setNotice('If an active account uses this email, a six-digit code has been sent. It expires in 10 minutes and works once.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not request a reset code.'); }
    finally { setBusy(false); }
  }
  async function finish() {
    setBusy(true); setError('');
    try {
      await client.request('POST', '/auth/password-reset/finish', { challengeId, code: digits.join(''), password });
      setNotice('Password updated. Sign in with your new password.');
      setChallengeId(''); setDigits(['', '', '', '', '', '']); setPassword(''); setConfirm('');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not update your password.'); }
    finally { setBusy(false); }
  }
  return <>
    <button type="button" onClick={() => { setEmail(initialEmail); setNotice(''); setError(''); setChallengeId(''); setOpen(true); }} className="text-xs font-semibold text-brand-purple underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-purple">Reset password</button>
    <Modal open={open} onClose={() => setOpen(false)} title="Reset your password">
      {staff ? <p className="text-sm leading-relaxed text-muted">Staff password reset is managed by a system administrator.</p> : <>
        <p className="text-sm leading-relaxed text-muted">Enter the email on your XTRA-CASH account. We’ll send a one-use code if the account is active.</p>
        {!challengeId && <div className="mt-4 space-y-3"><Field label="Email address"><Input type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} /></Field><Button className="w-full" loading={busy} disabled={!email.trim()} onClick={() => void start()}>Send reset code</Button></div>}
        {challengeId && <div className="mt-4 space-y-3"><p className="text-sm text-ink">{notice}</p><Field label="Six-digit code"><div className="flex gap-2" onPaste={event => { const pasted = event.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6); if (!pasted) return; event.preventDefault(); setDigits(Array.from({ length: 6 }, (_, i) => pasted[i] ?? '')); digitRefs.current[Math.min(pasted.length, 5)]?.focus(); }}>
          {digits.map((digit, index) => <input key={index} ref={element => { digitRefs.current[index] = element; }} aria-label={`Code digit ${index + 1}`} inputMode="numeric" autoComplete={index === 0 ? 'one-time-code' : 'off'} maxLength={1} value={digit} onChange={event => { const next = event.target.value.replace(/\D/g, '').slice(-1); setDigits(current => current.map((value, i) => i === index ? next : value)); if (next && index < 5) digitRefs.current[index + 1]?.focus(); }} onKeyDown={event => { if (event.key === 'Backspace' && !digit && index > 0) digitRefs.current[index - 1]?.focus(); }} className="h-12 min-w-0 flex-1 rounded-xl border border-line bg-white text-center text-lg font-bold text-ink focus:border-brand-purple focus:outline-none focus:ring-2 focus:ring-brand-purple/20" />)}
        </div></Field><Field label="New password"><div className="flex gap-2"><Input type={showPassword ? 'text' : 'password'} autoComplete="new-password" value={password} onChange={event => setPassword(event.target.value)} /><button type="button" onClick={() => setShowPassword(value => !value)} className="shrink-0 rounded-xl border border-line px-3 text-xs font-bold text-brand-purple">{showPassword ? 'Hide' : 'Show'}</button></div></Field><Field label="Confirm new password"><Input type={showPassword ? 'text' : 'password'} autoComplete="new-password" value={confirm} onChange={event => setConfirm(event.target.value)} /></Field><Button className="w-full" loading={busy} disabled={digits.some(value => !value) || password.length < 12 || password !== confirm} onClick={() => void finish()}>Update password</Button><button type="button" onClick={() => { setChallengeId(''); setDigits(['', '', '', '', '', '']); setNotice(''); }} className="w-full text-center text-xs font-semibold text-brand-purple underline">Send another code</button></div>}
        {notice && !challengeId && <p className="mt-3 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</p>}
        {error && <Alert tone="red">{error}</Alert>}
      </>}
      <div className="mt-4 flex justify-end"><Button variant="secondary" onClick={() => setOpen(false)}>Close</Button></div>
    </Modal>
  </>;
}
export function Tabs<T extends string>({ value, onChange, options, tabbed = false, idPrefix = 'tabs' }: { value: T; onChange: (v: T) => void; options: { value: T; label: string; count?: number }[]; tabbed?: boolean; idPrefix?: string }) {
  return (
    <div role={tabbed ? 'tablist' : undefined} className="mb-4 flex w-full max-w-full gap-1 overflow-x-auto rounded-xl border border-line bg-white p-1 [scrollbar-width:none]">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          id={tabbed ? `${idPrefix}-${o.value}` : undefined}
          role={tabbed ? 'tab' : undefined}
          aria-selected={tabbed ? value === o.value : undefined}
          aria-controls={tabbed ? `${idPrefix}-panel-${o.value}` : undefined}
          onClick={() => onChange(o.value)}
          className={cx('min-h-10 shrink-0 rounded-lg px-3 py-1.5 text-sm font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-purple', value === o.value ? 'bg-ink text-white' : 'text-muted hover:text-ink')}
        >
          {o.label}
          {o.count !== undefined ? <span className={cx('ml-1.5 rounded-full px-1.5 text-xs', value === o.value ? 'bg-brand text-white' : 'bg-surface')}>{o.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

/**
 * The XTRA-CASH card: the official card artwork (apps serve /brand/card.jpg; the logo and chip
 * are printed on it) with the cardholder's details on top. A frozen card shows the frosted ice
 * artwork (/brand/card-frozen.jpg) with its own logo. Gradients show if an image is missing.
 * No card-network logo until XTRA-CASH has an issuing agreement.
 */
export function XtraCard({ name, maskedPan, expiry, frozen, interactive = false, kind = 'VIRTUAL', pan, cvv }: { name: string; maskedPan: string; expiry: string; frozen?: boolean; interactive?: boolean; kind?: 'VIRTUAL' | 'PHYSICAL'; pan?: string; cvv?: string }) {
  const [flipped, setFlipped] = useState(false);
  const shownCvv = cvv ? kind === 'PHYSICAL' ? `••${cvv.slice(-1)}` : cvv : null;
  const face = (back: boolean) => <div
    className={cx(
      'absolute inset-0 overflow-hidden rounded-2xl bg-cover bg-center p-5 shadow-lg',
      frozen ? 'text-ink' : 'text-white',
      back ? 'bg-[linear-gradient(135deg,#30104f,#7416a2_55%,#cf1b82)]' : '',
    )}
    style={!back ? { backgroundImage: frozen
      ? 'url(/brand/card-frozen.jpg), linear-gradient(135deg, #bfe3f5 0%, #6fb3d9 100%)'
      : 'url(/brand/card.jpg), linear-gradient(135deg, #fb9320 0%, #e55b51 30%, #b51d8a 60%, #5c2394 100%)' } : undefined}
  >
    {back ? <>
      <div className="-mx-5 mt-2 h-10 bg-black/75" />
      <div className="mt-5 flex items-center justify-end gap-3 rounded-lg bg-white px-3 py-2 text-ink">
        <span className="text-[10px] font-bold uppercase tracking-widest">Security code</span>
        <strong className="font-mono tracking-[.25em]">{shownCvv ?? '•••'}</strong>
      </div>
      <div className="mt-4 space-y-2 text-sm">
        <p className="text-[10px] font-bold uppercase tracking-widest text-white/75">Card number</p>
        <p className="font-mono tracking-widest">{pan ?? maskedPan}</p>
        <p className="pt-1 text-[10px] font-bold uppercase tracking-widest text-white/75">Expires</p>
        <p className="font-mono">{expiry}</p>
      </div>
      {!pan || !cvv ? <p className="absolute bottom-3 left-5 right-5 text-[10px] leading-snug text-white/75">Full card details are not available from the current card issuer connection.</p> : null}
    </> : <>
      {frozen && <div className="relative flex items-start justify-between"><Logo /><span className="rounded-full bg-ink/80 px-2 py-0.5 text-xs font-bold text-white">FROZEN</span></div>}
      {!frozen && <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/35 to-transparent" />}
      <div className="absolute bottom-5 left-5 right-5">
        <div className="whitespace-nowrap font-mono text-base tracking-widest drop-shadow sm:text-lg">{maskedPan}</div>
        <div className={cx('mt-2 flex justify-between text-xs font-semibold uppercase drop-shadow', frozen ? 'text-ink/80' : 'text-white/90')}><span>{name}</span><span>{expiry}</span></div>
      </div>
    </>}
  </div>;
  return (
    interactive ? <button type="button" onClick={() => setFlipped(value => !value)} aria-label={`${flipped ? 'Show front of' : 'Flip'} XTRA-CASH card`} aria-pressed={flipped} className="block w-full max-w-sm rounded-2xl text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#a617d3]">
      <div className="relative block aspect-[1.586] [perspective:1100px]"><div className={cx('absolute inset-0 transition-transform duration-500 [transform-style:preserve-3d]', flipped ? '[transform:rotateY(180deg)]' : '')}>
        <div className="absolute inset-0 [backface-visibility:hidden]">{face(false)}</div>
        <div className="absolute inset-0 [backface-visibility:hidden] [transform:rotateY(180deg)]">{face(true)}</div>
      </div></div>
      <span className="mt-2 block text-center text-xs font-semibold text-purple-800">Tap card to {flipped ? 'show front' : 'view card details'}</span>
    </button> : <div role="img" aria-label={`XTRA-CASH card ${maskedPan}${frozen ? ', frozen' : ''}`} className="relative aspect-[1.586] w-full max-w-sm overflow-hidden rounded-2xl">{face(false)}</div>
  );
}

/**
 * Approved Brand Kit 2026 lockups, served unchanged by both web apps.
 * `light`/`mono` select the supplied white lockup; never reconstruct or recolour the wordmark.
 */
export function Logo({ light, mono, className, markOnly, size = 28 }: { light?: boolean; mono?: boolean; className?: string; markOnly?: boolean; size?: number }) {
  return (
    <span className={cx('inline-flex max-w-full shrink-0 items-center', className)} role="img" aria-label="XTRA-CASH">
      <img src={markOnly ? '/brand/mark.png' : light || mono ? '/brand/lockup-white.png' : '/brand/lockup.png'} alt="" aria-hidden="true"
        width={markOnly ? size : 1920} height={markOnly ? size : 420}
        style={{ width: markOnly ? size : (size + 12) * 1920 / 420, height: markOnly ? size : 'auto', maxWidth: '100%' }} className="object-contain" />
    </span>
  );
}
