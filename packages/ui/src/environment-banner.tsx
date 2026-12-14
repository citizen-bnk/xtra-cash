export function EnvironmentBanner() {
  if (process.env.NEXT_PUBLIC_XTRA_ENVIRONMENT !== 'uat') return null;
  return <div role="status" className="sticky top-0 z-[100] flex min-h-8 items-center justify-center bg-amber-300 px-3 py-1 text-center text-[11px] font-extrabold uppercase tracking-wide text-[#32144e] shadow-sm">
    UAT test environment · isolated data · no live payments
  </div>;
}

