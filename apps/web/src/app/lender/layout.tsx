'use client';
import { InboxReminder } from '@/components/InboxReminder';
import { Activity, BadgeCheck, Banknote, CircleHelp, FileStack, Inbox, LayoutDashboard, Tags } from 'lucide-react';
import { RequireRole } from '@/lib/guard';
import { LenderGate } from '@/components/LenderGate';
import type { NavItem } from '@xtra/ui';
import { LenderPersonalAccess } from '@/components/LenderPersonalAccess';

const NAV: NavItem[] = [
  { href: '/lender', label: 'Investments', icon: LayoutDashboard, exact: true },
  { href: '/lender/accreditation', label: 'Accreditation', short: 'Accredit', icon: BadgeCheck },
  { href: '/lender/inbox', label: 'Partner inbox', short: 'Inbox', icon: Inbox },
  { href: '/lender/contact', label: 'Contact XTRA-CASH', short: 'Contact', icon: CircleHelp },
  { href: '/lender/funds', label: 'Funds', icon: Banknote, feature: 'personalLoans' },
  { href: '/lender/offers', label: 'Offers & criteria', short: 'Offers', icon: Tags, feature: 'personalLoans' },
  { href: '/lender/campaigns', label: 'Nearby campaigns', short: 'Campaigns', icon: Tags, feature: 'nearbyStores' },
  { href: '/lender/loans', label: 'Loan book', short: 'Loans', icon: FileStack, feature: 'personalLoans' },
  { href: '/lender/applications', label: 'Loan applications', short: 'Applications', icon: FileStack, feature: 'personalLoans' },
  { href: '/lender/usage', label: 'Performance insights', icon: Activity, feature: 'personalLoans' },
  { href: '/lender/ai', label: 'XTRA-Lender-AI', short: 'Lender AI', icon: Tags, feature: 'personalLoans' },
];
export default function LenderLayout({ children }: { children: React.ReactNode }) {
  return <RequireRole roles={['LENDER']}><InboxReminder/><LenderGate nav={NAV} footer={<LenderPersonalAccess/>}>{children}</LenderGate></RequireRole>;
}
