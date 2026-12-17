'use client';
import { useState } from 'react';
import type { LenderDocument } from '@xtra/shared';

export type DocumentView = 'CURRENT' | LenderDocument['status'];

export function useDocumentView(documents: LenderDocument[]) {
  const [view, setView] = useState<DocumentView>('CURRENT');
  const matches = (doc: LenderDocument) => view === 'CURRENT' ? doc.status !== 'REJECTED' : doc.status === view;
  const options: { value: DocumentView; label: string }[] = [
    { value: 'CURRENT', label: 'Current' },
    { value: 'UPLOADED', label: 'Uploaded' },
    { value: 'ACCEPTED', label: 'Accepted' },
    { value: 'REJECTED', label: 'Rejected' },
  ];
  const controls = <div className="my-3 flex flex-wrap gap-2" role="group" aria-label="Filter documents by status">
    {options.map(option => {
      const count = documents.filter(doc => option.value === 'CURRENT' ? doc.status !== 'REJECTED' : doc.status === option.value).length;
      return <button key={option.value} type="button" aria-pressed={view === option.value}
        onClick={() => setView(option.value)}
        className={'rounded-full border px-3 py-1.5 text-xs font-semibold ' + (view === option.value
          ? 'border-brand-purple bg-brand-purple text-white' : 'border-line text-muted hover:text-brand-purple')}>
        {option.label} <span className="ml-1 tabular-nums">{count}</span>
      </button>;
    })}
  </div>;
  return { view, matches, controls };
}
