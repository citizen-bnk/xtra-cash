import type { Metadata } from 'next';
import IntakeChat from './IntakeChat';

export const metadata: Metadata = {
  title: 'Business conversation | XTRA-CASH',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default function BusinessIntakePage() {
  return <IntakeChat />;
}
