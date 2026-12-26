'use client';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { formatZAR } from '@xtra/shared';
import { Alert, Card, Loading, PageHeader, RecordActions, RecordLine, Tabs, useApi } from '@xtra/ui';

type MoyaLoanDraft = { conversationId: string; provider: string; sender: string; state: string; step: string; email: string | null; mobile: string | null; amountCents: number | null; termMonths: number | null; purpose: string | null; applicationId: string | null; submittedAt: string | null; createdAt: string | null; updatedAt: string; applicationStatus: string | null; linkStatus: 'LINKED' | 'NOT_LINKED'; linkExpiresAt: string | null };
type Stage = 'ALL' | 'DRAFTS' | 'SUBMITTED' | 'REVIEW' | 'ACTION' | 'OFFERS' | 'FUNDING' | 'CLOSED';
const stageOptions: { value: Stage; label: string }[] = [
  { value: 'ALL', label: 'All applications' }, { value: 'DRAFTS', label: 'Drafts & chat intakes' },
  { value: 'SUBMITTED', label: 'Submitted' }, { value: 'REVIEW', label: 'Under review' },
  { value: 'ACTION', label: 'Action needed' }, { value: 'OFFERS', label: 'Offers' },
  { value: 'FUNDING', label: 'Accepted & funding' }, { value: 'CLOSED', label: 'Closed' },
];
const stageStatus: Record<Exclude<Stage, 'ALL' | 'DRAFTS'>, string[]> = {
  SUBMITTED: ['SUBMITTED', 'REFERRED'], REVIEW: ['UNDER_REVIEW'], ACTION: ['ACTION_REQUIRED'],
  OFFERS: ['OFFERS_AVAILABLE', 'OFFERED'], FUNDING: ['ACCEPTED', 'FUNDING_PENDING', 'DISBURSED'],
  CLOSED: ['FUNDING_FAILED', 'DECLINED', 'CANCELLED', 'SETTLED'],
};
const dateTime = (date?: string | null) => date && Number.isFinite(new Date(date).getTime())
  ? new Date(date).toLocaleString('en-ZA', { dateStyle: 'medium', timeStyle: 'short' }) : 'Not recorded';

function progress(status: string) {
  if (status === 'SUBMITTED') return 15;
  if (status === 'REFERRED') return 25;
  if (status === 'OFFERS_AVAILABLE') return 65;
  if (status === 'UNDER_REVIEW' || status === 'ACTION_REQUIRED') return 50;
  if (status === 'OFFERED') return 75;
  if (status === 'ACCEPTED' || status === 'FUNDING_PENDING') return 90;
  if (status === 'DISBURSED') return 100;
  return 0;
}

export default function ApplicationsReview() {
  const [stage, setStage] = useState<Stage>('ALL');
  const applications = useApi((c) => c.admin.personalApplications());
  const drafts = useApi(c => c.request<MoyaLoanDraft[]>('GET', '/admin/chat-integrations/moya-loan-drafts'));
  const selectedApplications = useMemo(() => {
    const all = applications.data ?? [];
    if (stage === 'ALL') return all;
    if (stage === 'DRAFTS') return [];
    const statuses = stageStatus[stage];
    return all.filter(app => statuses.includes(app.status));
  }, [applications.data, stage]);
  const counts = useMemo(() => {
    const all = applications.data ?? [];
    return {
      ALL: all.length,
      DRAFTS: drafts.data?.length ?? 0,
      SUBMITTED: all.filter(app => stageStatus.SUBMITTED.includes(app.status)).length,
      REVIEW: all.filter(app => stageStatus.REVIEW.includes(app.status)).length,
      ACTION: all.filter(app => stageStatus.ACTION.includes(app.status)).length,
      OFFERS: all.filter(app => stageStatus.OFFERS.includes(app.status)).length,
      FUNDING: all.filter(app => stageStatus.FUNDING.includes(app.status)).length,
      CLOSED: all.filter(app => stageStatus.CLOSED.includes(app.status)).length,
    } satisfies Record<Stage, number>;
  }, [applications.data, drafts.data]);

  return (
    <div className="space-y-5">
      <PageHeader title="Personal-loan oversight" subtitle="Follow requests by stage. Open a record to review customer or lender activity." />
      <details className="rounded-xl border border-line bg-white px-4 py-3 text-sm"><summary className="cursor-pointer font-semibold">How the loan request flow works</summary><p className="mt-2 text-muted">Customers submit one request. Active accredited lenders can assess eligible submitted requests and make offers. Drafts remain in administration until the applicant links an account and completes the required profile.</p></details>
      {applications.error && <Alert tone="red">{applications.error}</Alert>}
      {drafts.error && <Alert tone="red">Could not load chatbot drafts and intakes: {drafts.error}</Alert>}
      {(applications.loading && !applications.data) || (drafts.loading && !drafts.data) ? <Loading /> : <>
        <Tabs value={stage} onChange={setStage} options={stageOptions.map(option => ({ ...option, count: counts[option.value] }))} />
        {stage === 'DRAFTS' ? <Card className="overflow-hidden p-0">
          <div className="border-b border-line px-4 py-3"><h2 className="font-extrabold">Drafts and chatbot loan intakes</h2><p className="text-xs text-muted">Review captured details and the source conversation. Link credentials are never shown; the current account-link status is listed instead.</p></div>
          {!drafts.data?.length ? <p className="p-5 text-sm text-muted">No chatbot loan drafts or loan-related conversations have been captured.</p> : <div className="divide-y divide-line">{drafts.data.map(draft => {
            const chatHref = `/chat-integrations?conversation=${encodeURIComponent(draft.conversationId)}&sender=${encodeURIComponent(draft.sender)}`;
            return <article key={`${draft.provider}:${draft.conversationId}`} className="space-y-3 p-4">
              <div className="flex flex-wrap items-start gap-3"><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><b className="break-all">{draft.email || draft.sender || 'Chat applicant'}</b><span className="rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-bold uppercase text-violet-800">{draft.provider}</span><span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${draft.applicationId ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'}`}>{draft.applicationId ? (draft.applicationStatus || 'SUBMITTED') : draft.step.replaceAll('_', ' ')}</span></div><p className="mt-1 text-xs text-muted">Created {dateTime(draft.createdAt)} · Updated {dateTime(draft.updatedAt)}</p><p className="mt-1 text-xs text-muted">Reference: {draft.applicationId || 'Not assigned · draft/intake only'}</p></div><RecordActions label={`Actions for ${draft.email || draft.sender}`} actions={[{ label: 'Open source conversation', href: chatHref }, ...(draft.applicationId ? [{ label: 'Open submitted application', href: `/applications/${draft.applicationId}` }] : [])]} /></div>
              <dl className="grid gap-x-4 gap-y-2 rounded-xl bg-surface/70 p-3 text-xs sm:grid-cols-2 lg:grid-cols-4"><div><dt className="text-muted">Amount</dt><dd className="font-semibold">{draft.amountCents == null ? 'Not captured' : formatZAR(draft.amountCents)}</dd></div><div><dt className="text-muted">Term</dt><dd className="font-semibold">{draft.termMonths == null ? 'Not captured' : `${draft.termMonths} months`}</dd></div><div><dt className="text-muted">Purpose</dt><dd className="font-semibold">{draft.purpose || 'Not captured'}</dd></div><div><dt className="text-muted">Email from chat</dt><dd className="break-all font-semibold">{draft.email || 'Not captured'}</dd></div><div><dt className="text-muted">Mobile from chat</dt><dd className="font-semibold">{draft.mobile || 'Not captured'}</dd></div><div><dt className="text-muted">Account link</dt><dd className="font-semibold">{draft.linkStatus === 'LINKED' ? `Linked${draft.linkExpiresAt ? ` · expires ${dateTime(draft.linkExpiresAt)}` : ''}` : 'Not linked'}</dd></div><div><dt className="text-muted">Submission time</dt><dd className="font-semibold">{dateTime(draft.submittedAt)}</dd></div><div><dt className="text-muted">Reference</dt><dd className="break-all font-semibold">{draft.applicationId || 'Pending until submitted'}</dd></div></dl>
              <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-[11px] text-muted">Chat-provided email and mobile are unverified until matched to a signed-in XTRA-CASH profile. Link codes are hidden because they grant temporary account access.</p><Link href={chatHref} className="shrink-0 text-xs font-bold text-brand-purple underline">Open chat history</Link></div>
            </article>;
          })}</div>}
        </Card> : selectedApplications.length ? <div className="overflow-hidden rounded-2xl border border-line bg-white">
          {selectedApplications.map(app => <RecordLine key={app.id} title={<Link className="hover:underline" href={`/applications/${app.id}`}>{app.firstName} {app.lastName}</Link>} description={`${app.termMonths} months · ${app.purpose} · Created ${dateTime(app.createdAt)} · Ref ${app.id}`} value={formatZAR(app.amountCents)} status={app.status} progress={progress(app.status)} actions={<RecordActions label={`Actions for ${app.firstName} ${app.lastName}`} actions={[{ label: 'Open application', href: `/applications/${app.id}` }, { label: 'View applicant', href: `/users/${app.userId}` }]} />} />)}
        </div> : <Card><p className="text-sm text-muted">No applications in this stage.</p></Card>}
      </>}
    </div>
  );
}
