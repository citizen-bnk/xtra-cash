import type { Metadata } from 'next';
import EnquiryForm from './EnquiryForm';

export const metadata: Metadata = {
  title: 'XTRA-Payday for employers | XTRA-CASH',
  description: 'Ask about XTRA-Payday payroll and employee services for your business.',
  alternates: { canonical: '/payday/enquire' },
};

export default function Page() { return <EnquiryForm />; }
