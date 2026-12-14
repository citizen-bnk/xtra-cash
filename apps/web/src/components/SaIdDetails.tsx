'use client';

import { parseSaId } from '@xtra/shared';

/** Shows only data encoded in a valid South African ID; it is not identity verification. */
export function SaIdDetails({ value, dateOfBirth }: { value: string; dateOfBirth?: string }) {
  const parsed = parseSaId(value);
  if (!parsed.valid || !parsed.dateOfBirth) return null;
  const dob = parsed.dateOfBirth.toISOString().slice(0, 10);
  const mismatch = !!dateOfBirth && dateOfBirth.slice(0, 10) !== dob;
  return <div aria-live="polite" className="rounded-xl border border-violet-100 bg-violet-50/70 px-3 py-2 text-xs text-[#39214b]">
    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
      <p><span className="text-muted">Date of birth</span><br /><b>{dob}</b></p>
      <p><span className="text-muted">Recorded sex marker</span><br /><b>{parsed.gender === 'F' ? 'Female' : 'Male'}</b></p>
      <p><span className="text-muted">Status encoded in ID</span><br /><b>{parsed.citizen ? 'Citizen' : 'Permanent resident'}</b></p>
    </div>
    <p className={`mt-1.5 ${mismatch ? 'font-semibold text-amber-800' : 'text-muted'}`}>
      {mismatch ? 'The ID date differs from the saved date of birth. Please review both.' : 'Read from the ID format; confirm it against your document. This does not verify identity or citizenship.'}
    </p>
  </div>;
}

