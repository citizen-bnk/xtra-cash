'use client';
import { PartnerChecklist, PageHeader } from '@xtra/ui';
export default function Page() {
 return <div className="space-y-4"><PageHeader title="Provider compliance" subtitle="XTRA-CASH platform case. Lender cases are managed from each lender profile."/><PartnerChecklist entityKey="PLATFORM" office /></div>;
}
