'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Alert, Button, Field, Input, Loading, PageHeader, RecordActions, RecordLine, useApi } from '@xtra/ui';

type Developer = {
  id: string;
  email: string;
  organization: string | null;
  suspended_at: string | null;
  has_billing: boolean;
  subscription_status: string | null;
  open_cases: number;
};

export default function DevelopersPage() {
  const [filter, setFilter] = useState({ q: '', after: '' });
  const { data, loading, error } = useApi(c => c.request<{ developers: Developer[]; next: string | null }>(
    'GET', '/admin/developers?' + new URLSearchParams(filter)), [filter.q, filter.after]);

  return <div className="space-y-5">
    <PageHeader title="XTRA-API developers" subtitle="Manage integrations, support, agreements and commercial activity." />
    <form className="flex flex-wrap items-end gap-3" onSubmit={event => {
      event.preventDefault();
      const q = String(new FormData(event.currentTarget).get('q') ?? '').trim();
      setFilter({ q, after: '' });
    }}>
      <Field label="Email or organisation"><Input name="q" type="search" maxLength={160} /></Field>
      <Button type="submit">Search</Button>
    </form>
    {loading ? <Loading /> : error ? <Alert tone="red">{error}</Alert> : data && <>
      <div className="overflow-hidden rounded-2xl border border-line bg-white">
        {data.developers.map(developer => {
          const href = '/developers/' + developer.id;
          const billing = developer.subscription_status?.replaceAll('_', ' ') ?? (developer.has_billing ? 'Awaiting reconciliation' : 'Sandbox only');
          return <RecordLine key={developer.id}
            title={<Link href={href} className="hover:underline">{developer.organization || developer.email}</Link>}
            description={developer.organization ? developer.email : billing}
            value={developer.open_cases ? developer.open_cases + ' open' : undefined}
            status={developer.suspended_at ? 'Suspended' : billing}
            actions={<RecordActions label={'Actions for ' + developer.email} actions={[{ label: 'Manage developer', href }]} />}
          />;
        })}
        {!data.developers.length && <p className="p-4 text-sm text-muted">No developer accounts match this search.</p>}
      </div>
      <div className="flex gap-3">
        {filter.after && <Button variant="secondary" onClick={() => setFilter(current => ({ ...current, after: '' }))}>First page</Button>}
        {data.next && <Button variant="secondary" onClick={() => setFilter(current => ({ ...current, after: data.next! }))}>Next page</Button>}
      </div>
    </>}
  </div>;
}
