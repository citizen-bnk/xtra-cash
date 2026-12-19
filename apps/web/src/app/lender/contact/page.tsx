'use client';

import { DepartmentContactPanel, PageHeader } from '@xtra/ui';

export default function LenderContactPage() {
  return <div className="mx-auto max-w-3xl space-y-4">
    <PageHeader title="Contact XTRA-CASH" subtitle="Choose a team for partnership, finance, compliance or account support." />
    <DepartmentContactPanel title="Message a department" />
  </div>;
}
