import Link from 'next/link';
import { Apple, Download } from 'lucide-react';

function GooglePlayMark() {
  return <svg viewBox="0 0 24 24" aria-hidden="true" className="h-5 w-5"><path fill="#34A853" d="M3.2 2.8 14.1 12 3.2 21.2c-.4-.3-.7-.8-.7-1.4V4.2c0-.6.3-1.1.7-1.4Z"/><path fill="#4285F4" d="m3.2 2.8 13.1 7.7-2.2 1.5L3.2 2.8Z"/><path fill="#FBBC04" d="m16.3 10.5 4.1 2.4c.9.5.9 1.7 0 2.2l-4.1 2.4-2.2-5.5 2.2-1.5Z"/><path fill="#EA4335" d="m3.2 21.2 10.9-9.2 2.2 5.5-13.1 3.7Z"/></svg>;
}

function HuaweiMark() {
  return <svg viewBox="0 0 24 24" aria-hidden="true" className="h-5 w-5" fill="none" stroke="#d71920" strokeWidth="2.4" strokeLinecap="round"><path d="M12 11C8 8 8 4 10.5 3c2.4 1.3 2.6 5 .8 8M13 11c1.4-4.2 5-5.7 7-3.8-.1 2.8-3.2 5-7 4.8M14 13c4-.7 7 1.8 6.4 4.5-2.5 1.1-5.8-.8-7-4.3M11 14c-.8 4-4.1 6-6.4 4.5-.3-2.8 2.4-5.6 6.4-5.5M10.5 12c-4.2 1-7.2-1.3-6.8-4 2.4-1.3 5.9.2 7.4 4"/><circle cx="12" cy="12" r="1.2" fill="#d71920" stroke="none"/></svg>;
}

const stores = [
  { name: 'Google Play', mark: <GooglePlayMark /> },
  { name: 'App Store', mark: <Apple aria-hidden="true" className="h-5 w-5 shrink-0" /> },
  { name: 'AppGallery', mark: <HuaweiMark /> },
];

export function StoreBadges() {
  return <div className="flex flex-wrap items-center gap-2" aria-label="XTRA-CASH app stores">
    {stores.map(({ name, mark }) => <div key={name} aria-label={name} className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-white/25 bg-ink/55 px-2.5 py-1.5 text-white backdrop-blur-sm">
      {mark}
      <span className="text-[11px] font-bold leading-none">{name}</span>
    </div>)}
  </div>;
}

export function GetAppAction({ className = '' }: { className?: string }) {
  return <Link href="/install" className={`pressable inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-white px-4 font-extrabold text-ink shadow-lg ${className}`}>
    <Download aria-hidden="true" className="h-4 w-4" /> Get the app
  </Link>;
}
