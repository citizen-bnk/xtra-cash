"use client";
import { useEffect, useState } from "react";
import { BadgeCheck, CheckCircle2, Clock3, FileCheck2, HandCoins, WalletCards, Check, X, MessageCircle } from "lucide-react";
import { formatZAR, type LoanOffer } from "@xtra/shared";
import { RecordActions } from "./record-actions";
import { useApi, useAuth } from "./api";
import { Alert, Button, Card, Field, Input, Select, Modal, Textarea } from "./components";
import { CelebrationEffects } from "./celebration-effects";

export function CompetitionRelease({
  applicationId,
  reviewer,
  onChanged,
}: {
  applicationId: string;
  reviewer: boolean;
  onChanged: () => void;
}) {
  const { client } = useAuth(),
    data = useApi(
      (c) =>
        c.request<{
          competition: null | { status: string; winnerLenderId: string | null };
          consented: boolean;
        }>("GET", `/loan-operations/competitions/${applicationId}/state`),
      [applicationId],
    );
  const [reference, setReference] = useState(""),
    [confirmed, setConfirmed] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function act() {
    setBusy(true);
    setError("");
    try {
      await client.request(
        "POST",
        `/loan-operations/competitions/${applicationId}/${reviewer ? "release" : "consent"}`,
        reviewer ? { authorityReference: reference, confirmed } : { confirmed },
      );
      setConfirmed(false);
      data.reload();
      onChanged();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not save competition action",
      );
    } finally {
      setBusy(false);
    }
  }
  async function requestConsent() {
    setBusy(true);
    setError("");
    try {
      await client.request(
        "POST",
        `/loan-operations/competitions/${applicationId}/request-consent`,
        {},
      );
      onChanged();
      data.reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not request consent");
    } finally {
      setBusy(false);
    }
  }
  async function closeCompetition() {
    setBusy(true);
    setError("");
    try {
      await client.request(
        "POST",
        `/loan-operations/competitions/${applicationId}/close`,
        { authorityReference: reference, confirmed },
      );
      data.reload();
      onChanged();
      setConfirmed(false);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not close the competition",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card>
      <h2 className="font-bold">
        {reviewer
          ? "Invite all accredited lenders to make an offer"
          : "Let lenders create a suitable offer"}
      </h2>
      <p className="my-2 text-sm">
        {reviewer
          ? "Use this when no current product matches, or when you want lenders to compete. After applicant consent and document review, all active accredited lenders can review the request and create a matching product. Applicants can compare multiple lender offers and choose one."
          : "If current products do not match, you may let all active accredited lenders see a limited opportunity and review your declared finances to prepare an offer. Administration must release the request. You can compare lender offers and choose one before signing the agreement."}
      </p>
      {(error || data.error) && <Alert tone="red">{error || data.error}</Alert>}
      {data.data?.competition ? (
        <Alert tone="blue">
          {data.data.competition.status === "OPEN"
            ? "Open for lender offers. Opening or viewing does not reserve the request."
            : data.data.competition.winnerLenderId
              ? "Competition closed. The winning offer proceeds through agreement acceptance and funding controls."
              : "Competition closed without an offer. Administration will manage the next step."}
        </Alert>
      ) : (
        <div className="space-y-3">
          {reviewer && (
            <>
              <p className="text-sm">
                Applicant consent:{" "}
                {data.data?.consented ? "Recorded" : "Still required"}
              </p>
              {!data.data?.consented && (
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={requestConsent}
                >
                  Notify applicant to confirm consent
                </Button>
              )}
              <Field label="Release authorisation / sharing reference">
                <Input
                  maxLength={500}
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                />
              </Field>
            </>
          )}
          <label className="flex gap-2 text-sm">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            {reviewer
              ? "I reviewed the request and authorise release to all active accredited lenders."
              : "I consent to this all-lender matching and offer process."}
          </label>
          <Button
            disabled={
              busy ||
              !confirmed ||
              (reviewer &&
                (!data.data?.consented || reference.trim().length < 5))
            }
            onClick={act}
          >
            {reviewer
              ? "Release for competing offers"
              : "Confirm competition consent"}
          </Button>
          {!reviewer && data.data?.consented && (
            <p className="text-sm">
              Consent recorded. Administration will review and release your
              request.
            </p>
          )}
        </div>
      )}
      {reviewer && data.data?.competition?.status === "OPEN" && (
        <details className="mt-3">
          <summary className="cursor-pointer text-sm font-semibold">
            Close competition and intervene manually
          </summary>
          <Field label="Reason for closing competition">
            <Input
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              maxLength={500}
            />
          </Field>
          <label className="my-2 flex gap-2 text-sm">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            I authorise closing this competition before a winning offer.
          </label>
          <Button
            variant="secondary"
            disabled={busy || !confirmed || reference.trim().length < 5}
            onClick={closeCompetition}
          >
            Close competition
          </Button>
        </details>
      )}
    </Card>
  );
}
type CandidateOffer = { lenderId: string; selectionIssue: string | null; amountCents: number; termMonths: number; repaymentDays?: 1 | 7 | 30 | null; id: string; rank: number; lenderName: string; offerName: string; monthlyInterestRateBps: number; initiationFeeCents: number; monthlyServiceFeeCents: number; monthlyInstallmentCents: number; totalRepayableCents: number; costOfCreditCents: number };

export function OfferConversation({ applicationId, lenderId, focusId }: { applicationId: string; lenderId: string; focusId?: string }) {
  const { client } = useAuth();
  const path = `/loan-operations/competitions/${applicationId}/lenders/${lenderId}/messages`;
  const messages = useApi(c => c.request<{id: string; body: string; mine: boolean; createdAt: string}[]>('GET', path), [path]);
  const focused=messages.data?.some(m=>m.id===focusId);
  useEffect(()=>{if(focusId&&focused)document.getElementById('mail-'+focusId)?.scrollIntoView({block:'center'});},[focusId,focused]);
  const [body, setBody] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [key, setKey] = useState<string | null>(null);
  useEffect(() => {
    const timer = window.setInterval(() => { if (!document.hidden && navigator.onLine) void messages.reload(); }, 10000);
    return () => window.clearInterval(timer);
  }, [messages.reload]);
  async function send() {
    if (!body.trim() || busy) return;
    setBusy(true); setError('');
    const clientKey = key ?? crypto.randomUUID(); setKey(clientKey);
    try { await client.request('POST', path, {body: body.trim(), clientKey}); setBody(''); setKey(null); void messages.reload(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not send message'); }
    finally { setBusy(false); }
  }
  return <div className="space-y-3">
    <p className="text-sm text-muted">Private conversation about this loan. Please do not send passwords, PINs or full card details.</p>
    {(error || messages.error) && <Alert tone="red">{error || messages.error}</Alert>}
    <div className="max-h-72 space-y-3 overflow-y-auto" aria-live="polite" aria-label="Conversation messages">
      {messages.loading && !messages.data && <p className="text-sm text-muted">Loading messages…</p>}
      {messages.data?.length === 0 && <p className="text-sm text-muted">Start a conversation about this offer.</p>}
      {messages.data?.map(message => <div key={message.id} id={'mail-'+message.id} className={`rounded-xl p-3 text-sm ${message.id===focusId?"ring-2 ring-inset ring-purple-500":""} ${message.mine ? 'ml-6 bg-purple-50' : 'mr-6 bg-surface'}`}><p className="mb-1 text-xs text-muted">{message.mine ? 'You' : 'Reply'} · {new Date(message.createdAt).toLocaleString('en-ZA')}</p><p className="whitespace-pre-wrap break-words">{message.body}</p></div>)}
    </div>
    <Field label="Your message"><Textarea maxLength={2000} value={body} disabled={busy} onChange={e => { setBody(e.target.value); setKey(null); }} /></Field>
    <Button loading={busy} disabled={!body.trim() || busy} onClick={() => void send()}><MessageCircle size={16} /> Send message</Button>
  </div>;
}

export function LoanConversations({ applicationId }: { applicationId: string }) {
  const threads = useApi(c => c.request<{lenderId: string; lenderName: string}[]>('GET', `/loan-operations/competitions/${applicationId}/conversations`), [applicationId]);
  const [selected, setSelected] = useState('');
  const lenderId = selected || threads.data?.[0]?.lenderId;
  return <div className="space-y-3">{threads.error && <Alert tone="red">{threads.error}</Alert>}
    {!threads.data?.length && <p className="text-sm text-muted">Conversations become available when a lender sends an offer.</p>}
    {!!threads.data?.length && <Field label="Lender"><Select value={lenderId} onChange={e => setSelected(e.target.value)}>{threads.data.map(thread => <option key={thread.lenderId} value={thread.lenderId}>{thread.lenderName}</option>)}</Select></Field>}
    {lenderId && <OfferConversation key={lenderId} applicationId={applicationId} lenderId={lenderId} />}
  </div>;
}

export function CandidateOffers({ applicationId, onSelected, autoRefresh = false }: { applicationId: string; onSelected: () => void; autoRefresh?: boolean }) {
  const { client } = useAuth();
  const offers = useApi((c) => c.request<CandidateOffer[]>('GET', `/loan-operations/competitions/${applicationId}/offers`), [applicationId]);
  const [busy, setBusy] = useState(''), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [reviewId, setReviewId] = useState<string | null>(null);
  const [newOffer, setNewOffer] = useState<CandidateOffer | null>(null);
  const [decision, setDecision] = useState<{offer: CandidateOffer; action: 'select' | 'decline'} | null>(null);
  const [conversation, setConversation] = useState<CandidateOffer | null>(null);
  const reviewing = offers.data?.find(offer => offer.id === reviewId);
  useEffect(() => {
    const firstOffer = offers.data?.[0];
    if (!firstOffer || typeof window === 'undefined') return;
    const key = `xc-offer-announced-${applicationId}`;
    if (window.sessionStorage.getItem(key)) return;
    window.sessionStorage.setItem(key, '1');
    setNewOffer(firstOffer);
  }, [applicationId, offers.data]);
  useEffect(() => {
    if (!autoRefresh) return;
    const timer = window.setInterval(() => { if (!document.hidden && navigator.onLine) void offers.reload(); }, 15000);
    return () => window.clearInterval(timer);
  }, [autoRefresh, offers.reload]);
  async function act() {
    if (!decision || busy) return;
    setBusy(decision.offer.id); setError(''); setNotice('');
    try {
      await client.request('POST', `/loan-operations/competitions/${applicationId}/offers/${decision.offer.id}/${decision.action}`, {});
      const selected = decision.action === 'select'; setDecision(null); setReviewId(null);
      if (selected) onSelected();
      else { setNotice('Offer declined. Your request remains open for other offers.'); void offers.reload(); onSelected(); }
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save your choice'); void offers.reload(); }
    finally { setBusy(''); }
  }
  function later() { setReviewId(null); setNotice('You can return to these offers from your loan application. Offers remain subject to their expiry and availability.'); }
  function actions(offer: CandidateOffer) {
    return <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" disabled={!!busy || !!offer.selectionIssue} onClick={() => { setError(''); setDecision({offer, action:'select'}); }}><Check size={16} /> Accept offer</Button>
      <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => { setError(''); setDecision({offer, action:'decline'}); }}><X size={16} /> Decline</Button>
      <Button size="sm" variant="secondary" onClick={later}><Clock3 size={16} /> Act later</Button>
      <Button size="sm" variant="secondary" onClick={() => { setReviewId(null); setConversation(offer); }}><MessageCircle size={16} /> Message lender</Button>
    </div>;
  }
  if (offers.loading && !offers.data) return <p className="text-sm text-muted">Loading offers...</p>;
  return <section className="space-y-3" aria-label="Lender offers">
    <div className="flex items-center justify-between gap-2"><h2 className="text-lg font-bold">Choose your offer</h2><Button variant="secondary" size="sm" loading={offers.loading} onClick={() => void offers.reload()}>Refresh</Button></div>
    {(error || offers.error) && <Alert tone="red">{error || offers.error}</Alert>}
    {notice && <Alert tone="blue">{notice}</Alert>}
    {!offers.data?.length && !offers.error && <Alert tone="blue">Your request is with active accredited lenders. You will be notified when an offer is ready.</Alert>}
    {offers.data?.map(offer => <div key={offer.id} className="space-y-3 rounded-xl border border-line bg-white p-3">
      <div className="flex items-center gap-2"><button type="button" className="min-w-0 flex-1 text-left" onClick={() => setReviewId(offer.id)}>
        <span className="block truncate text-sm font-bold">{offer.lenderName} · {formatZAR(offer.monthlyInstallmentCents)}{offer.repaymentDays ? ' once' : ' / month'}</span>
        <span className="block truncate text-xs text-muted">{offer.repaymentDays ? `Due ${offer.repaymentDays} days after funding` : `${offer.termMonths} months`} · {formatZAR(offer.totalRepayableCents)} total{offer.rank === 1 ? ' · Lowest total cost' : ''}</span>
      </button><RecordActions label={`Actions for ${offer.lenderName} offer`} actions={[{label:'Offer details', onSelect:() => setReviewId(offer.id)}]} /></div>
      {offer.selectionIssue && <p className="text-sm text-amber-800">{offer.selectionIssue}</p>}
      {actions(offer)}
    </div>)}
    <Modal open={reviewId !== null && !decision} title="Offer details" onClose={() => setReviewId(null)}>
      {reviewing ? <div className="space-y-4"><h3 className="font-bold">{reviewing.lenderName} · {reviewing.offerName}</h3><p className="text-sm">{formatZAR(reviewing.amountCents)} · {reviewing.repaymentDays ? `one payment ${reviewing.repaymentDays} days after funding` : `${reviewing.termMonths} months`}</p>
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <div><dt>{reviewing.repaymentDays ? 'Single payment' : 'Monthly instalment'}</dt><dd className="font-bold">{formatZAR(reviewing.monthlyInstallmentCents)}</dd></div>
          <div><dt>Total repayment</dt><dd className="font-bold">{formatZAR(reviewing.totalRepayableCents)}</dd></div>
          <div><dt>Cost of credit</dt><dd>{formatZAR(reviewing.costOfCreditCents)}</dd></div>
          <div><dt>Monthly interest</dt><dd>{(reviewing.monthlyInterestRateBps / 100).toFixed(2)}%</dd></div>
          <div><dt>Initiation fee</dt><dd>{formatZAR(reviewing.initiationFeeCents)}</dd></div>
          <div><dt>{reviewing.repaymentDays ? 'Service fee (once)' : 'Monthly service fee'}</dt><dd>{formatZAR(reviewing.monthlyServiceFeeCents)}</dd></div>
        </dl>{reviewing.selectionIssue && <Alert tone="amber">{reviewing.selectionIssue}</Alert>}{actions(reviewing)}
      </div> : <Alert tone="amber">This offer is no longer available. Close this window to see current offers.</Alert>}
    </Modal>
    <Modal open={!!newOffer} title="Congratulations!" onClose={() => setNewOffer(null)}>
      {newOffer && <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#32144e] via-[#6816a8] to-[#c018a8] p-5 pt-20 text-white">
        <CelebrationEffects success chime />
        <p className="text-center text-xl font-extrabold">You have an offer from XTRA-CASH for {formatZAR(newOffer.amountCents)}.</p>
        <p className="mt-2 text-center text-sm text-white/85">Offered by {newOffer.lenderName}. Review the repayment details before accepting.</p>
        <div className="mt-5 grid gap-2 sm:grid-cols-2">
          <Button onClick={() => { setNewOffer(null); setReviewId(newOffer.id); }}>Review offer</Button>
          <Button variant="secondary" onClick={() => { window.location.href = `/app/loans?start=apply&amountCents=${newOffer.amountCents}`; }}>Get XTRA-CASH</Button>
        </div>
      </div>}
    </Modal>
    <Modal open={!!decision} title={decision?.action === 'select' ? 'Accept this offer?' : 'Decline this offer?'} onClose={() => { if (!busy) setDecision(null); }}>
      {decision && <div className="space-y-4"><p className="font-bold">{decision.offer.lenderName} · {formatZAR(decision.offer.monthlyInstallmentCents)} / month</p><p className="text-sm">{decision.offer.termMonths} months · {formatZAR(decision.offer.totalRepayableCents)} total repayment</p>
        <p className="text-sm">{decision.action === 'select' ? 'This selects your lender and closes all other offers for this application. You will then read and sign the loan agreement before funding can proceed.' : 'This removes only this offer. Your application stays open for other lender offers.'}</p>
        {error && <Alert tone="red">{error}</Alert>}
        <div className="flex gap-2"><Button loading={!!busy} disabled={!!busy} onClick={() => void act()}>{decision.action === 'select' ? 'Accept and continue' : 'Decline offer'}</Button><Button variant="secondary" disabled={!!busy} onClick={() => setDecision(null)}>Cancel</Button></div>
      </div>}
    </Modal>
    <Modal open={!!conversation} title={`Message ${conversation?.lenderName ?? 'lender'}`} onClose={() => setConversation(null)}>{conversation && <OfferConversation key={conversation.lenderId} applicationId={applicationId} lenderId={conversation.lenderId} />}</Modal>
  </section>;
}

export function LoanJourney({
  status,
  reviewer,
  externalPayment = false,
}: {
  status: string;
  reviewer: boolean;
  externalPayment?: boolean;
}) {
  const steps = [
    { label: "Request submitted", icon: HandCoins },
    { label: "Lenders reviewing", icon: Clock3 },
    { label: "Review loan offers", icon: BadgeCheck },
    { label: "Sign agreement", icon: FileCheck2 },
    { label: "Funds to wallet", icon: WalletCards },
    { label: "Manage & repay", icon: CheckCircle2 },
  ];
  const index = status === "OFFERS_AVAILABLE" ? 2 : ["SUBMITTED", "REFERRED", "UNDER_REVIEW", "ACTION_REQUIRED"].includes(status)
    ? 1
    : status === "OFFERED" ? 2
      : status === "ACCEPTED" ? 3
        : status === "FUNDING_PENDING" ? 4
          : status === "DISBURSED" ? 5 : 0;
  const complete = status === "DISBURSED" ? 6 : status === "FUNDING_PENDING" ? 3 : status === "ACCEPTED" ? 2 : ["OFFERED","OFFERS_AVAILABLE"].includes(status) ? 1 : 0;
  const currentStep = steps[index];
  const StepIcon = currentStep.icon;
  const message = status === "OFFERED" || status === "OFFERS_AVAILABLE"
    ? "Your lender has sent an offer. Compare the full costs and repayment schedule, then accept only if you agree."
    : status === "ACCEPTED"
      ? "Your agreement is accepted. After the lender sends the funds, XTRA-CASH admin confirms the transfer and credits your wallet."
      : status === "FUNDING_PENDING"
        ? "Your funds are being confirmed for wallet credit. No further action is needed right now."
        : status === "DISBURSED"
          ? externalPayment ? "Your wallet has been credited. Open your loan to view the repayment schedule and make payments." : "Your wallet is funded. Check your wallet balance and loan repayment schedule."
          : status === "ACTION_REQUIRED"
            ? "Your lender needs a little more information. Open the application activity to respond."
            : status === "DECLINED"
              ? "This request was declined. Review the recorded reason in your application activity."
              : reviewer
                ? "Active accredited lenders are reviewing your request. You will be notified when offers are available."
                : "Your request is with active accredited lenders. We’ll notify you when there is an offer or an action to take.";
  return (
    <Card className="overflow-hidden border-[#e7d8f1] p-0">
      <div className="bg-gradient-to-r from-[#32144e] via-[#5c2394] to-[#a617d3] px-4 py-3 text-white">
        <div className="flex items-center justify-between gap-3"><div><p className="text-[10px] font-bold uppercase tracking-[.15em] text-white/70">Loan journey</p><h2 className="mt-0.5 text-base font-bold text-white">{currentStep.label}</h2></div><span className="grid h-10 w-10 place-items-center rounded-xl bg-white/15"><StepIcon className="h-5 w-5" /></span></div>
        <div className="mt-3 h-1 overflow-hidden rounded-full bg-white/20"><div className="h-full rounded-full bg-[#fb9320] transition-all" style={{ width: `${((index + 1) / steps.length) * 100}%` }} /></div>
      </div>
      <div className="p-4">
        <ol className="grid grid-cols-3 gap-y-3 sm:grid-cols-6">
          {steps.map(({ label, icon: Icon }, i) => <li key={label} className="flex min-w-0 flex-col items-center gap-1.5 px-1 text-center"><span className={`grid h-8 w-8 place-items-center rounded-full ${i <= complete ? "bg-emerald-100 text-emerald-700" : i === index ? "bg-[#f3e7f8] text-brand-purple ring-2 ring-brand/25" : "bg-surface text-muted"}`}>{i < complete ? <CheckCircle2 className="h-5 w-5" /> : <Icon className="h-4 w-4" />}</span><span className={`text-[10px] leading-tight ${i === index ? "font-bold text-ink" : "text-muted"}`}>{label}</span></li>)}
        </ol>
        <p className="mt-4 rounded-xl bg-[#f8f2fc] px-3 py-2.5 text-sm leading-relaxed text-ink">{message}</p>
      </div>
    </Card>
  );
}
