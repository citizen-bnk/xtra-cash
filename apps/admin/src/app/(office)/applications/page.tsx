'use client';
import Link from 'next/link';
import { formatZAR } from '@xtra/shared';
import { Alert, Card, Loading, PageHeader, RecordActions, RecordLine, useApi } from '@xtra/ui';

type MoyaLoanDraft = { conversationId: string; sender: string; state: string; step: string; email: string | null; mobile: string | null; amountCents: number | null; termMonths: number | null; purpose: string | null; applicationId: string | null; submittedAt: string | null; updatedAt: string; applicationStatus: string | null };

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
  const applications = useApi((c) => c.admin.personalApplications());
  const moyaDrafts = useApi(c => c.request<MoyaLoanDraft[]>('GET', '/admin/chat-integrations/moya-loan-drafts'));
  return (
    <div className="space-y-5">
      <PageHeader title="Personal-loan oversight" subtitle="Monitor customer and lender activity. Open a request only to investigate or intervene when needed." />
      <details className="rounded-xl border border-line bg-white px-4 py-3 text-sm"><summary className="cursor-pointer font-semibold">How the loan request flow works</summary><p className="mt-2 text-muted">Customers submit one request. All active accredited lenders may assess it and make offers; the customer compares the three lowest-cost offers and chooses. Administration can intervene or confirm funding when needed.</p></details>
      <Card className="overflow-hidden p-0"><div className="border-b border-line px-4 py-3"><h2 className="font-extrabold">Moya loan requests</h2><p className="text-xs text-muted">Requests captured in Moya are visible here. Only submitted requests with a linked, complete XTRA-CASH profile enter the lender review queue.</p></div>{moyaDrafts.loading&&!moyaDrafts.data?<Loading/>:!moyaDrafts.data?.length?<p className="p-4 text-sm text-muted">No Moya loan requests captured yet.</p>:<div className="divide-y divide-line">{moyaDrafts.data.map(draft=><RecordLine key={draft.conversationId} title={<Link className="hover:underline" href={`/chat-integrations?conversation=${encodeURIComponent(draft.conversationId)}&sender=${encodeURIComponent(draft.sender)}`}>{draft.email||draft.sender}</Link>} description={`${draft.applicationId?`Application ${draft.applicationId} · ${draft.applicationStatus||draft.step}`:`Saved draft · ${draft.step.replaceAll('_',' ')}`} · ${draft.purpose||'Purpose not captured'}`} value={draft.amountCents==null?'—':formatZAR(draft.amountCents)} status={draft.applicationStatus||'DRAFT'} actions={<RecordActions label={`Moya loan request ${draft.email||draft.sender}`} actions={[{label:'Open Moya conversation',href:`/chat-integrations?conversation=${encodeURIComponent(draft.conversationId)}&sender=${encodeURIComponent(draft.sender)}`},...(draft.applicationId?[{label:'Open submitted application',href:`/applications/${draft.applicationId}`}]:[])]}/>} />)}</div>}</Card>
      {applications.error && <Alert tone="red">{applications.error}</Alert>}
      {applications.loading ? <Loading /> : applications.data?.length ? <div className="overflow-hidden rounded-2xl border border-line bg-white">
        {applications.data.map((a) => <RecordLine key={a.id} title={<Link className="hover:underline" href={`/applications/${a.id}`}>{a.firstName} {a.lastName}</Link>} description={`${a.termMonths} months · ${a.purpose}`} value={formatZAR(a.amountCents)} status={a.status} progress={progress(a.status)} actions={<RecordActions label={`Actions for ${a.firstName} ${a.lastName}`} actions={[{ label: 'Open application', href: `/applications/${a.id}` }, { label: 'View applicant', href: `/users/${a.userId}` }]} />} />)}
      </div> : <Card><p className="text-sm text-muted">No personal-loan applications yet.</p></Card>}
    </div>
  );
}
