'use client';
import { useEffect, useRef, useState } from 'react';
import { ArrowUp, ArrowUpRight, Bot, FilePenLine, LockKeyhole, Sparkles } from 'lucide-react';
import { bpsToPercent, formatZAR, type OfferAssistantResponse, type OfferInput } from '@xtra/shared';
import { Alert, Badge, BoundedSlider, Button, cx, useApi, useAuth } from '@xtra/ui';
import { Message, MessageContent, MessageResponse } from './ai-elements/message';
import { LocationTargetPicker } from './LocationTargetPicker';
import type { LocationTarget } from '@xtra/shared';

const goals = ['Grow my loan book', 'Improve repayments', 'Grow returns', 'Reach more customers', 'Protect available funds', 'Launch a welcome offer'];
type ChatMessage = { role: 'user' | 'assistant'; content: string };
export function OfferAssistant({ onReview, onManual, onPlan }: { onReview: (draft: OfferInput) => void; onManual: () => void; onPlan?: () => void }) {
  const { client } = useAuth();
  const book = useApi(c => c.lender.stats());
  const caps = useApi(c => c.lender.fundingInstructions());
  const capacity = useApi(c => c.request<{availableCents:number}>('GET','/lender/capacity'));
  const [goal,setGoal] = useState(''), [product,setProduct] = useState<'PERSONAL'|'BNPL'>('PERSONAL');
  const [messages, setMessages] = useState<ChatMessage[]>([{ role: 'assistant', content: 'Let’s build an offer that works for your business and your borrowers. What would you like to improve: returns, the quality of your loan book, or your reach? Tell me whether it’s for BNPL or personal loans.' }]);
  const [text, setText] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<OfferAssistantResponse | null>(null);
  const [locationTarget, setLocationTarget] = useState<LocationTarget | null>(null);
  const [suggestion, setSuggestion] = useState<{ query: string; radiusMeters: number } | null>(null);
  const [monthlyTarget, setMonthlyTarget] = useState<number | null>(null);
  const [planBusy, setPlanBusy] = useState(false);
  const [planResult, setPlanResult] = useState<{ commitmentCents: number; projectedFeesCents: number; trackingRef: string } | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const available = Math.max(0, capacity.data?.availableCents ?? 0);
  const updateDraft = (key: keyof OfferInput, value: number) => setDraft(previous => previous?.draft ? { ...previous, draft: { ...previous.draft, [key]: value } } : previous);
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [messages, busy]);
  async function send(value = text) {
    if (!value.trim() || busy) return;
    const next: ChatMessage[] = [...messages, { role: 'user', content: value.trim() }];
    setMessages(next); setText(''); setBusy(true); setError(null);
    try {
      const r = await client.lender.assistOffer(next.slice(-12).map(m => ({ ...m, content: m.content.slice(0, 2000) })));
      setMessages([...next, { role: 'assistant', content: r.message }]);
      const limit = capacity.data?.availableCents ?? book.data?.availableCents ?? 0;
      const bounded = r.draft && limit >= 5000 ? { ...r.draft, minAmountCents: Math.min(r.draft.minAmountCents,limit), maxAmountPerUserCents: Math.min(r.draft.maxAmountPerUserCents,limit) } : r.draft;
      setDraft(bounded ? { ...r, draft: bounded } : null);
      setMonthlyTarget(Math.min(limit, r.monthlyOriginationTargetCents ?? limit));
      setPlanResult(null);
      if (r.advertisingArea) setSuggestion(r.advertisingArea);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not reach the assistant'); }
    finally { setBusy(false); }
  }
  async function createFeePlan() {
    if (!monthlyTarget || monthlyTarget < 5_000 || planBusy) return;
    setPlanBusy(true); setPlanError(null);
    try {
      const r = await client.request<{ commitmentCents: number; projectedFeesCents: number; trackingRef: string }>('POST', '/lender/fee-commitment/forecast', { monthlyOriginationTargetCents: monthlyTarget });
      setPlanResult(r); onPlan?.();
    } catch (e) { setPlanError(e instanceof Error ? e.message : 'Could not prepare the fee plan.'); }
    finally { setPlanBusy(false); }
  }
  return <section className="mb-8 overflow-hidden rounded-3xl border border-line bg-white shadow-sm" aria-label="AI offer assistant">
    <div className="flex flex-wrap items-center justify-between gap-3 bg-ink px-6 py-5 text-white">
      <div className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-2xl bg-white/10"><Sparkles className="h-5 w-5 text-brand-orange" /></span><div><h2 className="font-bold">Your lending co-pilot</h2><p className="text-xs text-white/65">Start with a conversation. Finish with an offer you control.</p></div></div>
      <Badge tone="brand">Advisor</Badge>
    </div>
    <div className="grid lg:grid-cols-5">
      <div className="border-b border-line p-5 lg:col-span-3 lg:border-b-0 lg:border-r">
        <div className="max-h-[330px] min-h-[160px] space-y-5 overflow-y-auto pr-2" role="log" aria-live="polite" aria-label="Offer planning conversation">
          {messages.map((m, i) => <Message from={m.role} key={i} className={cx(m.role === 'user' && 'rounded-2xl bg-brand-soft p-3')}><MessageContent className="text-ink">{m.role === 'assistant' && <span className="mb-1 flex items-center gap-1 text-xs font-semibold text-brand-violet"><Bot className="h-3.5 w-3.5" /> XTRA-CASH assistant</span>}<MessageResponse components={{ a: ({ children }) => <span>{children}</span>, img: () => null }}>{m.content}</MessageResponse></MessageContent></Message>)}
          {busy && <div className="flex items-center gap-2 text-sm text-muted" role="status"><span className="h-2 w-2 animate-pulse rounded-full bg-brand" /> Considering your goals and loan book…</div>}
          <div ref={end} />
        </div>
        {messages.length === 1 && <div className="my-4 space-y-3"><div className="flex flex-wrap gap-2">{goals.map(g => <button key={g} aria-pressed={goal===g} disabled={busy} onClick={() => setGoal(g)} className={cx('rounded-full border px-3 py-2 text-xs font-medium',goal===g?'border-brand bg-brand-soft text-brand-purple':'border-line hover:border-brand')}>{g}</button>)}</div><div className="flex gap-2">{(['PERSONAL','BNPL'] as const).map(p=><button key={p} aria-pressed={product===p} onClick={()=>setProduct(p)} className={cx('rounded-full border px-3 py-2 text-xs font-semibold',product===p?'border-brand bg-brand-soft text-brand-purple':'border-line')}>{p==='PERSONAL'?'Personal loans':'BNPL'}</button>)}</div><Button size="sm" disabled={!goal||busy} onClick={()=>send(goal+' for '+(product==='PERSONAL'?'personal loans':'BNPL'))}><Sparkles size={14}/> Get recommendation</Button></div>}
        {error && <div className="my-3 space-y-2"><Alert tone="amber">The advisor could not respond. Please retry your request.</Alert><Button variant="secondary" size="sm" onClick={()=>send(messages.at(-1)?.content ?? '')}>Retry</Button></div>}
        <form onSubmit={e => { e.preventDefault(); send(); }} className="mt-4 flex items-end gap-2 rounded-2xl border border-line bg-surface p-2 focus-within:ring-2 focus-within:ring-brand/20">
          <textarea aria-label="Message to lending assistant" placeholder="e.g. A 6-month personal loan with lower arrears risk…" value={text} onChange={e => setText(e.target.value)} maxLength={2000} rows={2} className="min-h-12 flex-1 resize-none bg-transparent px-2 py-2 text-sm outline-none" onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} />
          <Button aria-label="Send message" type="submit" loading={busy} disabled={!text.trim()} className="h-10 w-10 px-0"><ArrowUp className="h-4 w-4" /></Button>
        </form>
        <p className="mt-2 flex items-center gap-1.5 text-[11px] text-muted"><LockKeyhole className="h-3 w-3" /> Uses your aggregate book. Keep customer names, IDs and documents out of the chat.</p>
      </div>
      <aside className="bg-surface/70 p-5 lg:col-span-2">
        {draft?.draft ? <>
          <Badge tone="brand">{draft.source === 'guided-fallback' ? 'Editable starting point' : 'AI recommendation'} · not published</Badge><h3 className="mt-3 text-xl font-bold">{draft.draft.name}</h3><p className="mt-1 text-sm text-muted">{draft.draft.description}</p>
          <div className="mt-5 grid grid-cols-2 gap-3 text-sm">
            <Metric label="Product" value={draft.draft.productType === 'PERSONAL' ? 'Personal loan' : 'BNPL'} />
            <Metric label="Period" value={`${draft.draft.termMonths} months`} /><Metric label="Monthly interest" value={bpsToPercent(draft.draft.monthlyInterestRateBps)} />
            <Metric label="Maximum" value={formatZAR(draft.draft.maxAmountPerUserCents)} />
          </div>
          <div className="mt-4 space-y-3 rounded-2xl border border-line bg-white p-3">
            <BoundedSlider label="Monthly interest" value={draft.draft.monthlyInterestRateBps} min={0} max={caps.data?.maxRateBps ?? 0} step={1} inputUnit="percent" format={bpsToPercent} onChange={n=>updateDraft('monthlyInterestRateBps',n)}/>
            <BoundedSlider label="Term (months)" value={draft.draft.termMonths} min={1} max={24} onChange={n=>updateDraft('termMonths',n)} inputUnit="number" format={String}/>
            <BoundedSlider label="Maximum per customer" value={draft.draft.maxAmountPerUserCents} min={draft.draft.minAmountCents} max={Math.max(draft.draft.minAmountCents,Math.min(10000000,available))} step={100} onChange={n=>updateDraft('maxAmountPerUserCents',n)} format={formatZAR}/>
          </div>
          {draft.example && <div className="mt-5 rounded-2xl border border-line bg-white p-4 text-sm"><p className="font-semibold">Example on {formatZAR(draft.example.principalCents)}</p><p className="mt-2">{draft.draft.termMonths} × {formatZAR(draft.example.monthlyInstallmentCents)}</p><p className="text-muted">Total repayment {formatZAR(draft.example.totalRepayableCents)}</p><div className="mt-3 border-t border-line pt-3"><p className="text-xs text-muted">Lender surplus after platform share</p><b>{formatZAR(draft.example.lenderRevenueCents)}</b><p className="mt-1 text-xs text-muted">Before funding, operating costs and credit losses. At a hypothetical 5% loss of principal: {formatZAR(draft.example.lenderRevenueCents - Math.round(draft.example.principalCents * .05))}.</p></div></div>}
          <p className="my-4 text-xs text-muted">{draft.eligibleConsumers} of {draft.totalConsumers} verified shoppers meet the criteria, before affordability. This is a scenario, not a profit forecast.</p>
          {<div className="mb-3 rounded-xl border border-line bg-white p-3">
            <BoundedSlider label="Monthly lending target" value={monthlyTarget ?? 0} min={0} max={Math.min(1000000000,available)} step={100} onChange={setMonthlyTarget}/>
            <Button className="mt-2" size="sm" variant="secondary" disabled={!monthlyTarget || monthlyTarget < 5000} loading={planBusy} onClick={() => void createFeePlan()}>Set fee plan</Button>
            {planResult && <p className="mt-2 text-xs text-emerald-800">3-month fee estimate {formatZAR(planResult.projectedFeesCents)} · commitment {formatZAR(planResult.commitmentCents)} · ref {planResult.trackingRef}</p>}
            {planError && <p className="mt-2 text-xs text-red-700">{planError}</p>}
            <p className="mt-1 text-[10px] text-muted">Estimate only. Payment still needs to reach XTRA-CASH and be confirmed before activation.</p>
          </div>}
          <Button onClick={() => onReview({ ...draft.draft!, locationTarget })} className="w-full">Review offer <ArrowUpRight className="h-4 w-4" /></Button>
        </> : <><Badge tone="brand">Built around your book</Badge><h3 className="mt-3 text-lg font-bold">Better lending starts with a better plan.</h3><p className="mt-2 text-sm leading-relaxed text-muted">Explore pricing, loan periods and lending limits together. Your assistant explains the trade-offs, then prepares a draft for your review.</p><div className="mt-6 space-y-4"><Metric label="Available to lend" value={book.data ? formatZAR(book.data.availableCents) : '—'} /><Metric label="Active loans" value={book.data?.activeLoans ?? '—'} /><Metric label="Loans in arrears" value={book.data ? `${book.data.loansInArrears} of ${book.data.activeLoans}` : '—'} /></div><p className="mt-6 text-xs text-muted">Nothing is changed or published without you saving it.</p></>}
      </aside>
    </div>
    <div className="border-t border-line p-5"><LocationTargetPicker value={locationTarget} onChange={setLocationTarget} suggestion={suggestion} /></div>
  </section>;
}
function Metric({ label, value }: { label: string; value: React.ReactNode }) { return <div><div className="text-xs text-muted">{label}</div><div className="mt-1 font-semibold">{value}</div></div>; }

