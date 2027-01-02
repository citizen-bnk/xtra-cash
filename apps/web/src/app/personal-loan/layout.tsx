import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Explore personal loan options in South Africa',
  description: 'Choose an amount and repayment period, then check available loan products. See the total cost and lender terms before accepting. Credit subject to eligibility and lender approval.',
  alternates: { canonical: '/personal-loan' },
};

export default function Layout({ children }: { children: React.ReactNode }) { return children; }
