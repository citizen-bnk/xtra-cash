'use client';
import { ApiProvider, EnvironmentBanner, ToastProvider } from '@xtra/ui';
import { usePathname } from 'next/navigation';
import { API_URL } from '@/lib/config';
import { PwaProvider } from '@/components/pwa';
import { InstallSheet } from '@/components/InstallApp';

export function Providers({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  if (pathname === '/scanqr' || pathname === '/scanqr/') return <ApiProvider baseUrl={API_URL} storageKey="xtra.web.tokens"><ToastProvider><EnvironmentBanner/>{children}</ToastProvider></ApiProvider>;
  return (
    <ApiProvider baseUrl={API_URL} storageKey="xtra.web.tokens">
      <ToastProvider>
        <EnvironmentBanner />
        <PwaProvider>
          {children}
          <InstallSheet />
        </PwaProvider>
      </ToastProvider>
    </ApiProvider>
  );
}

