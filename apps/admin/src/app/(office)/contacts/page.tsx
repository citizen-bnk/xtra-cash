'use client';

import { DepartmentContactPanel, PageHeader } from '@xtra/ui';

export default function DepartmentContactsPage() {
  return <div className="mx-auto max-w-3xl space-y-4">
    <PageHeader title="Contact XTRA-CASH teams" subtitle="Send a message to an authorised operational department. The recipient address stays protected." />
    <DepartmentContactPanel title="Department message" />
  </div>;
}
