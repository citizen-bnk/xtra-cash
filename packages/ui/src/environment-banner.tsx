export function EnvironmentBanner() {
  const environment = process.env.NEXT_PUBLIC_XTRA_ENVIRONMENT;
  if (environment !== 'uat' && environment !== 'dev') return null;
  return <div role="status" className="sticky top-0 z-[100] flex min-h-8 items-center justify-center bg-amber-300 px-3 py-1 text-center text-[11px] font-extrabold uppercase tracking-wide text-[#32144e] shadow-sm">
    {environment === 'dev' ? 'DEV' : 'UAT'} test environment · isolated data · no live payments
  </div>;
}

