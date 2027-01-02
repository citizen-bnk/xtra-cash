import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import './globals.css';
import { Providers } from './providers';

const inter = localFont({ src: [{ path: '../../public/fonts/inter-regular.ttf', weight: '400' }, { path: '../../public/fonts/inter-bold.ttf', weight: '700' }], variable: '--font-inter', display: 'swap' });
// Brand Guide 2026: Fredoka for headings, big numbers and the wordmark; Inter for body and UI.
const fredoka = localFont({ src: '../../public/fonts/fredoka.ttf', variable: '--font-fredoka', display: 'swap' });

export const metadata: Metadata = {
  metadataBase: new URL('https://xtra-cash.com'),
  title: { default: 'XTRA-CASH South Africa | Explore loan options and bills', template: '%s · XTRA-CASH' },
  description: 'Explore loan options from independent lenders, review the cost before accepting, and keep track of bills with XTRA-CASH. Credit subject to eligibility and lender approval.',
  applicationName: 'XTRA-CASH',
  openGraph: { type: 'website', siteName: 'XTRA-CASH', locale: 'en_ZA', title: 'XTRA-CASH South Africa', description: 'Explore loan options and manage bills. See terms and costs before you decide.', url: 'https://xtra-cash.com' },
  twitter: { card: 'summary_large_image', title: 'XTRA-CASH South Africa', description: 'Explore loan options and manage bills.' },
  // Installed on iPhone/iPad from Safari's "Add to Home Screen": full screen, branded status bar.
  appleWebApp: { capable: true, title: 'XTRA-CASH', statusBarStyle: 'black-translucent' },
  formatDetection: { telephone: false },
};
export const viewport: Viewport = {
  themeColor: '#2a1640',
  width: 'device-width',
  initialScale: 1,
  // Draw under the notch and home indicator; screens add safe-area padding themselves.
  viewportFit: 'cover',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-ZA" className={`${inter.variable} ${fredoka.variable}`}>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
