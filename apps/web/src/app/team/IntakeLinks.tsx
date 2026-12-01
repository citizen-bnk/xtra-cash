'use client';

import { useCallback, useEffect, useState } from 'react';
import { PAYDAY_QUESTIONS, type PaydayIntake, type PaydayQuestion } from '@xtra/shared';
import { Alert, Button, Card, Input, RecordActions, RecordLine, Textarea, useClient } from '@xtra/ui';

const fields = Object.keys(PAYDAY_QUESTIONS) as PaydayQuestion[];
const initial = fields.filter(field => field !== 'payrollSetup' && field !== 'decisionProcess');

export default function IntakeLinks({ business, employer, hasDraft, onUse }: {
  business: string;
  employer?: { id: string; legalName: string; contactChannel: string };
  hasDraft: boolean;
  onUse: (link: PaydayIntake, merge: boolean) => void;
}) {
  const client = useClient();
  const [links, setLinks] = useState<PaydayIntake[]>([]);
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState<PaydayQuestion[]>(initial);
  const [created, setCreated] = useState<{ url: string; message: string; recipient: string }>();
  const [review, setReview] = useState<PaydayIntake>();
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const reload = useCallback(async () => {
    setLinks(await client.request<PaydayIntake[]>('GET','/payday/intake/links'));
  }, [client]);
  useEffect(() => { reload().catch(cause => setError(cause.message)); }, [reload]);

  async function run(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    setStatus('');
    try { await task(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not complete this action.'); }
    finally { setBusy(false); }
  }
  return <Card className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h3 className="text-lg font-bold">Representative replies</h3>
      <div className="flex gap-2">
        <Button type="button" size="sm" variant="secondary" loading={busy} onClick={() => void run(reload)}>Refresh replies</Button>
        <Button type="button" size="sm" onClick={() => setEditing(!editing)}>{editing ? 'Close' : 'Ask by link'}</Button>
      </div>
    </div>
    {error && <Alert tone="red">{error}</Alert>}
    {status && <p role="status" className="text-sm">{status}</p>}
    {editing && <form className="space-y-3 rounded-xl border border-line p-4" onSubmit={event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      const connected = data.has('attach') && employer;
      const label = String(data.get('business'));
      const recipient = String(data.get('recipient') ?? '').trim();
      void run(async () => {
        const result = await client.request<{ token: string }>('POST','/payday/intake/links', {
          business: label, questions: selected, employerId: connected ? employer.id : undefined,
        });
        const url = new URL('/business-intake', location.origin);
        url.hash = 'invite=' + result.token;
        setCreated({ url:url.href, recipient, message:`Hello,\n\nThank you for speaking with XTRA-CASH. Please use this private link to answer the remaining questions for ${label}. It expires in seven days.\n\n${url.href}\n\nXTRA-CASH Business Development` });
        setEditing(false);
        await reload();
      });
    }}>
      <label className="block text-sm font-semibold">Business name<Input name="business" required maxLength={160} defaultValue={business || employer?.legalName} /></label>
      <label className="block text-sm font-semibold">Recipient email (optional)<Input name="recipient" type="email" defaultValue={employer?.contactChannel.includes('@') ? employer.contactChannel : undefined} /></label>
      {employer && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="attach" />Attach to {employer.legalName}</label>}
      <fieldset className="grid gap-2 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold">Choose only the questions you still need</legend>
        {fields.map(key => <label key={key} className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={selected.includes(key)} onChange={event =>
            setSelected(current => event.target.checked ? fields.filter(field => field === key || current.includes(field)) : current.filter(field => field !== key))} />
          {PAYDAY_QUESTIONS[key].label}
        </label>)}
      </fieldset>
      <Button type="submit" loading={busy} disabled={!selected.length}>Create private link</Button>
    </form>}
    {created && <div className="space-y-2 rounded-xl bg-brand-soft p-3">
      <label className="block text-sm font-semibold">Private link<Input readOnly value={created.url} /></label>
      <label className="block text-sm font-semibold">Message to review<Textarea value={created.message} onChange={event => setCreated({ ...created, message: event.target.value })} /></label>
      <div className="flex flex-wrap items-center gap-3 text-sm font-semibold text-brand-purple">
        <Button size="sm" variant="secondary" onClick={() => void run(async () => {
          await navigator.clipboard.writeText(created.url);
          setStatus('Private link copied.');
        })}>Copy link</Button>
        <a className="underline" href={`mailto:${encodeURIComponent(created.recipient)}?subject=${encodeURIComponent('XTRA-CASH business follow-up')}&body=${encodeURIComponent(created.message)}`}>Open email draft</a>
        <a className="underline" target="_blank" rel="noreferrer" href={`https://wa.me/?text=${encodeURIComponent(created.message)}`}>Open WhatsApp draft</a>
        <button type="button" className="underline" onClick={() => setCreated(undefined)}>Hide link</button>
      </div>
    </div>}
    {!links.length && !editing && <p className="text-sm text-muted">No question links yet.</p>}
    <div className="rounded-xl border border-line">
      {links.map(link => {
        const state = link.submitted_at ? 'Answered' : link.revoked_at ? 'Revoked' : new Date(link.expires_at) <= new Date() ? 'Expired' : 'Awaiting reply';
        return <RecordLine key={link.id} title={link.business_label} status={state}
          description={link.employer_id ? 'Linked to employer' : link.questions.length + ' questions'}
          actions={link.answers || state === 'Awaiting reply' ? <RecordActions actions={[
            ...(link.answers ? [{ label:'Review answers',onSelect:() => setReview(link) }] : []),
            ...(state === 'Awaiting reply' ? [{ label:'Revoke link', onSelect:() => void run(async () => {
              await client.request('POST',`/payday/intake/links/${link.id}/revoke`);
              await reload();
            }) }] : []),
          ]} /> : undefined} />;
      })}
    </div>
    {review && <div className="space-y-3 rounded-xl border border-line p-4">
      <h4 className="font-bold">{review.business_label}</h4>
      <dl className="space-y-2 break-words text-sm">{review.questions.filter(key => review.answers?.[key]).map(key =>
        <div key={key}><dt className="font-semibold">{PAYDAY_QUESTIONS[key].label}</dt><dd>{review.answers?.[key]}</dd></div>)}</dl>
      <div className="flex flex-wrap gap-2">
        {!review.employer_id && <>
          {hasDraft && <Button size="sm" onClick={() => { onUse(review,true); setReview(undefined); }}>Add answers to current draft</Button>}
          <Button size="sm" variant={hasDraft ? 'secondary' : 'primary'} onClick={() => { onUse(review,false); setReview(undefined); }}>Use answers in a new lead</Button>
        </>}
        <Button size="sm" variant="secondary" onClick={() => setReview(undefined)}>Close answers</Button>
      </div>
    </div>}
  </Card>;
}
