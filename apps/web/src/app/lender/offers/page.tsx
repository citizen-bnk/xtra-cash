'use client';
import { useEffect, useRef, useState } from 'react';
import { Plus, Sparkles, Users } from 'lucide-react';
import { bpsToPercent, EMPLOYMENT_LABELS, EmploymentStatus, formatZAR, PROVINCES, quoteLoan, type LoanOffer, type OfferInput } from '@xtra/shared';
import { Alert, Button, Card, cx, Empty, Field, Input, Loading, Modal, MoneyInput, PageHeader, RecordActions, RecordLine, Textarea, useAction, useApi, useAuth, useToast } from '@xtra/ui';
import { FeeCommitmentSlider } from '@/components/FeeCommitmentSlider';
import { OfferAssistant } from '@/components/OfferAssistant';
import { LenderCapacity } from '@xtra/ui';
import { LocationTargetPicker } from '@/components/LocationTargetPicker';
import { BoundedSlider } from '@xtra/ui';

const blank: OfferInput = {
  productType: 'BNPL',
  name: '',
  description: '',
  monthlyInterestRateBps: 300,
  termMonths: 3,
  repaymentDays: null,
  initiationFeeCents: 5_000,
  monthlyServiceFeeCents: 2_500,
  minAmountCents: 10_000,
  maxAmountPerUserCents: 300_000,
  minMonthlyIncomeCents: 300_000,
  minCreditScore: 550,
  minAge: 18,
  maxAge: 70,
  employmentStatuses: [],
  provinces: [],
  active: true,
};

export default function OffersPage() {
  const { client } = useAuth();
  const toast = useToast();
  const offers = useApi((c) => c.lender.offers());
  const org = useApi((c) => c.lender.org());
  const commitment = useApi(c => c.request<{ required: boolean; projectedFeesCents: number | null; commitmentCents: number | null; agreementReference: string | null; paidAt: string | null }>('GET', '/lender/fee-commitment'));
  const paymentInfo = useApi(c => c.lender.fundingInstructions());
  const activationBlocked = commitment.data?.required === true && !commitment.data.paidAt;
  const toggle = useAction(async (offer: LoanOffer) => {
    await client.lender.updateOffer(offer.id, { active: !offer.active, suspended: false });
    toast(offer.active ? 'Offer paused' : 'Offer activated');
    offers.reload();
  });
  const suspend = useAction(async (offer: LoanOffer) => {
    await client.lender.updateOffer(offer.id, { active: false, suspended: true });
    toast('Offer suspended');
    offers.reload();
  });
  const [editing, setEditing] = useState<LoanOffer | 'new' | null>(null);
  const [draft, setDraft] = useState<OfferInput | null>(null);
  const [assistantOpen, setAssistantOpen] = useState(false);

  if (!offers.data) return offers.error ? <Alert tone="red">{offers.error}</Alert> : <Loading />;
  const live = org.data?.accreditationStatus === 'ACCREDITED';
  const activeOffers = offers.data.filter(o => o.active);
  if (activationBlocked) return <div id="fee-commitment" className="space-y-4">
    <h1 className="text-xl font-bold">Offer setup</h1>
    <FeeCommitmentSlider />
    <a href="/lender/funds" className="inline-block rounded-lg bg-brand-purple px-4 py-2 font-semibold text-white">View funding</a>
  </div>;

  return (
    <div>
      <header className="xc-brand-banner mb-4 flex flex-wrap items-center justify-between gap-3 rounded-3xl p-5 text-white">
        <div><h1 className="text-xl font-bold text-white">Your offers</h1><p className="mt-1 text-sm text-white">{activeOffers.length} active · {offers.data.length} total</p></div>
        <Button onClick={() => setAssistantOpen(true)}><Sparkles size={16} /> Plan an offer</Button>
      </header>
      {!live && <div className="mb-4"><Alert tone="amber">Offers go live for shoppers once your stall is accredited.</Alert></div>}
      {toggle.error && <div className="mb-4"><Alert tone="red">{toggle.error}</Alert></div>}
      {suspend.error && <div className="mb-4"><Alert tone="red">{suspend.error}</Alert></div>}
      {activationBlocked && <Card className="flex flex-wrap items-center justify-between gap-3 border-amber-200 bg-amber-50 p-3">
        <div className="min-w-0"><h2 className="text-sm font-bold text-amber-950">Fee commitment</h2><p className="text-xs text-amber-900">{commitment.data?.commitmentCents == null ? 'Get a three-month estimate from your lending target.' : `${formatZAR(commitment.data.commitmentCents)} commitment · ${formatZAR(commitment.data.projectedFeesCents ?? 0)} estimated platform fees.`} Draft offers can still be saved.</p>
          {commitment.data?.commitmentCents!=null&&!commitment.data.paidAt&&<p className="mt-1 text-[11px] text-amber-900">{paymentInfo.data?.bankDetails?`EFT to XTRA-CASH using reference ${commitment.data.agreementReference}. Finance confirms receipt before activation.`:'Payment instructions are not configured. Contact XTRA-CASH finance to settle this forecast.'}</p>}
        </div><Button size="sm" variant="secondary" onClick={()=>setAssistantOpen(true)}><Sparkles size={15}/> Plan with AI</Button>
      </Card>}
      <LenderCapacity path="/lender/capacity" />

      {offers.data.length === 0 ? (
        <Empty title="No offers yet">Create your first offer: set pricing and who you want to lend to.</Empty>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-line bg-white">
          {offers.data.map((o) => (
            <div key={o.id} className="border-b border-line last:border-0">
              <RecordLine title={o.name} description={`${o.productType === 'PERSONAL' ? 'Personal loan' : 'BNPL'} · ${o.repaymentDays ? `single payment in ${o.repaymentDays} day${o.repaymentDays === 1 ? '' : 's'}` : `${o.termMonths} months`} · ${bpsToPercent(o.monthlyInterestRateBps)} / month`} value={`${formatZAR(o.minAmountCents, { decimals: false })}–${formatZAR(o.maxAmountPerUserCents, { decimals: false })}`} status={o.suspended ? 'SUSPENDED' : o.active ? 'ACTIVE' : 'PAUSED'} actions={<RecordActions label={`Actions for ${o.name}`} actions={[{ label: 'Edit offer', onSelect: () => { setDraft(null); setEditing(o); } }, { label: o.suspended ? 'Resume offer' : o.active ? 'Pause offer' : 'Activate offer', disabled: toggle.loading || suspend.loading, onSelect: () => toggle.run(o) }, ...(o.suspended ? [] : [{ label: 'Suspend offer', disabled: toggle.loading || suspend.loading, onSelect: () => suspend.run(o) }])]} />} />
              <details className="px-4 pb-3 text-sm text-ink">
                <summary className="cursor-pointer font-semibold text-brand-purple">Eligibility & pricing</summary>
                <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
                  <Kv k="Initiation fee" v={formatZAR(o.initiationFeeCents)} />
                  <Kv k={o.repaymentDays ? 'Service fee (once)' : 'Service fee'} v={o.repaymentDays ? formatZAR(o.monthlyServiceFeeCents) : `${formatZAR(o.monthlyServiceFeeCents)} / month`} />
                  <Kv k="Minimum income" v={formatZAR(o.minMonthlyIncomeCents, { decimals: false })} />
                  <Kv k="Welcome offer" v={o.welcomeOnly ? 'First loan only' : 'Standard'} />
                  <Kv k="Income multiple" v={o.incomeMultiple ? `${o.incomeMultiple} × offer limit` : 'Minimum income'} />
                  <Kv k="Minimum credit score" v={o.minCreditScore || 'Any'} />
                  <Kv k="Age range" v={`${o.minAge}–${o.maxAge}`} />
                  <Kv k="Employment" v={o.employmentStatuses.length ? o.employmentStatuses.map((e) => EMPLOYMENT_LABELS[e]).join(', ') : 'Any employment'} />
                  <Kv k="Provinces" v={o.provinces.length ? o.provinces.join(', ') : 'All provinces'} />
                  {o.locationTarget && <Kv k="Local advertising" v={`${o.locationTarget.label} · ${o.locationTarget.radiusMeters} m`} />}
                </div>
                {o.description && <p className="mt-2 leading-relaxed">{o.description}</p>}
              </details>
            </div>
          ))}
        </div>
      )}
      {editing && (
        <OfferEditor
          offer={editing === 'new' ? null : editing}
          draft={draft}
          activationBlocked={activationBlocked}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            offers.reload();
            toast('Offer saved');
          }}
        />
      )}
      <Modal open={assistantOpen} onClose={() => setAssistantOpen(false)} title="Plan an offer">
        <div className="max-h-[78vh] overflow-y-auto"><OfferAssistant onPlan={() => void commitment.reload()} onManual={() => { setAssistantOpen(false); setDraft(null); setEditing('new'); }} onReview={d => { setAssistantOpen(false); setDraft(d); setEditing('new'); }} /></div>
      </Modal>
    </div>
  );
}

function Kv({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="rounded-lg bg-surface px-3 py-2">
      <div className="text-xs text-muted">{k}</div>
      <div className="font-medium">{v}</div>
    </div>
  );
}

function OfferEditor({ offer, draft, activationBlocked, onClose, onSaved }: { offer: LoanOffer | null; draft: OfferInput | null; activationBlocked: boolean; onClose: () => void; onSaved: () => void }) {
  const { client } = useAuth();
  const caps = useApi((c) => c.lender.fundingInstructions());
  const capacity = useApi(c => c.request<{availableCents:number; bnplLimit:number|null; personalLimit:number|null; bnplCommitted:number; personalCommitted:number}>('GET','/lender/capacity'));
  const [f, setF] = useState<OfferInput>(() => offer ? { ...blank, ...offer, description: offer.description ?? '' } : draft ? { ...blank, ...draft } : { ...blank });
  const initialized = useRef(false);
  const [reach, setReach] = useState<{ eligibleConsumers: number; totalConsumers: number } | null>(null);
  const allocation = f.productType === 'BNPL' ? (capacity.data?.bnplLimit ?? 0)-(capacity.data?.bnplCommitted ?? 0) : (capacity.data?.personalLimit ?? 0)-(capacity.data?.personalCommitted ?? 0);
  const amountMax = Math.max(5000, Math.min(10000000, capacity.data?.availableCents ?? 0, allocation));
  const slider = (key: keyof OfferInput, label: string, min: number, max: number, step: number, format: (n:number)=>string) => <BoundedSlider label={label} value={Number(f[key] ?? min)} min={min} max={max} step={step} format={format} inputScale={key.endsWith('Cents') || key==='monthlyInterestRateBps' ? 100 : 1} onChange={value=>setF(previous=>{
    const next={...previous,[key]:value};
    next.maxAmountPerUserCents=Math.min(amountMax,Math.max(next.minAmountCents,next.maxAmountPerUserCents));
    next.minAmountCents=Math.min(next.minAmountCents,next.maxAmountPerUserCents);
    next.minMonthlyIncomeCents=Math.max(next.minMonthlyIncomeCents,next.maxAmountPerUserCents*(next.incomeMultiple ?? 0));
    return next;
  })}/>;
  useEffect(() => {
    if (initialized.current || !capacity.data || !caps.data) return;
    initialized.current = true;
    setF(previous => {
      const limit = Math.max(5000, Math.min(10000000, capacity.data!.availableCents,
        previous.productType === 'BNPL' ? (capacity.data!.bnplLimit ?? 0)-(capacity.data!.bnplCommitted ?? 0) : (capacity.data!.personalLimit ?? 0)-(capacity.data!.personalCommitted ?? 0)));
      const maximum = Math.min(limit, previous.maxAmountPerUserCents);
      return { ...previous, maxAmountPerUserCents: maximum, minAmountCents: Math.min(previous.minAmountCents, maximum),
        monthlyInterestRateBps: Math.min(previous.monthlyInterestRateBps, caps.data!.maxRateBps),
        monthlyServiceFeeCents: Math.min(previous.monthlyServiceFeeCents, caps.data!.maxMonthlyServiceFeeCents),
        minMonthlyIncomeCents: Math.max(previous.minMonthlyIncomeCents, maximum*(previous.incomeMultiple ?? 0)) };
    });
  }, [capacity.data, caps.data]);
  const toggle = <T extends string>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  useEffect(() => {
    const t = setTimeout(() => {
      client.lender
        .previewReach({
          minMonthlyIncomeCents: f.minMonthlyIncomeCents,
          minCreditScore: f.minCreditScore,
          minAge: f.minAge,
          maxAge: f.maxAge,
          employmentStatuses: f.employmentStatuses,
          provinces: f.provinces,
        })
        .then(setReach)
        .catch(() => setReach(null));
    }, 400);
    return () => clearTimeout(t);
  }, [client, f.minMonthlyIncomeCents, f.minCreditScore, f.minAge, f.maxAge, f.employmentStatuses, f.provinces]);

  const save = useAction(async () => {
    const { id: _i, lenderId: _l, createdAt: _c, updatedAt: _u, lender: _x, ...payload } = f as any;
    if (activationBlocked) payload.active = false;
    if (offer) await client.lender.updateOffer(offer.id, payload);
    else await client.lender.createOffer(payload);
    onSaved();
  });

  let example = null;
  try {
    example = quoteLoan(Math.max(f.minAmountCents, Math.min(100_000, f.maxAmountPerUserCents)), f);
  } catch {
    example = null;
  }

  if (!capacity.data || !caps.data) return <Modal open onClose={onClose} title="Offer limits">{capacity.error || caps.error || "Loading limits�"}</Modal>;
  return (
    <Modal open onClose={onClose} title={offer ? 'Edit offer' : 'New offer'}>
      <div className="max-h-[70vh] space-y-4 overflow-y-auto pr-1">
        <Field label="Product"><select className="h-10 w-full rounded-xl border border-line px-3 text-sm" value={f.productType} onChange={e => {
          const productType=e.target.value as 'BNPL'|'PERSONAL';
          const available=Math.max(0,Math.min(capacity.data?.availableCents ?? 0, productType==='BNPL' ? (capacity.data?.bnplLimit ?? 0)-(capacity.data?.bnplCommitted ?? 0) : (capacity.data?.personalLimit ?? 0)-(capacity.data?.personalCommitted ?? 0)));
          const maximum=Math.max(5000,Math.min(f.maxAmountPerUserCents,available));
          setF({...f,productType, maxAmountPerUserCents:maximum, minAmountCents:Math.min(f.minAmountCents,maximum), welcomeOnly:productType==='BNPL' && (f.welcomeOnly ?? false)});
        }}><option value="BNPL">BNPL · card purchases</option><option value="PERSONAL">Personal loan · application & review</option></select></Field>
        <Field label="Offer name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Everyday Xtra" /></Field>
        {f.productType === 'BNPL' && <label className="flex items-center gap-2 text-sm text-ink"><input type="checkbox" checked={f.welcomeOnly ?? false} onChange={e => setF({ ...f, welcomeOnly: e.target.checked })} /> Welcome offer · first loan only</label>}
        <div className="grid grid-cols-2 gap-3">
          {slider('monthlyInterestRateBps','Interest per month',0,caps.data?.maxRateBps ?? 0,1,n=>bpsToPercent(n))}
          {f.productType === 'PERSONAL' ? <Field label="Repayment schedule"><select className="h-10 w-full rounded-xl border border-line px-3 text-sm" value={f.repaymentDays ?? ''} onChange={e => setF({ ...f, repaymentDays: e.target.value ? Number(e.target.value) as 1 | 7 | 30 : null, termMonths: e.target.value ? 1 : Math.max(1, f.termMonths || 3) })}><option value="">Monthly</option><option value="1">Tomorrow</option><option value="7">Next week</option><option value="30">Next month</option></select></Field> : slider('termMonths','Term (months)',1,24,1,String)}
          {f.productType === 'PERSONAL' && !f.repaymentDays && slider('termMonths','Term (months)',1,24,1,String)}
          {slider('minAmountCents','Minimum amount',5000,Math.max(5000,Math.min(amountMax,f.maxAmountPerUserCents)),100,n=>formatZAR(n,{decimals:false}))}
          {slider('maxAmountPerUserCents','Max per shopper',Math.min(amountMax,Math.max(5000,f.minAmountCents)),amountMax,100,n=>formatZAR(n,{decimals:false}))}
        </div>
        {example && (
          <div className="rounded-xl bg-surface px-3 py-2 text-sm">
            Example: {formatZAR(example.principalCents)} → {f.repaymentDays ? `one payment in ${f.repaymentDays} day${f.repaymentDays === 1 ? '' : 's'}` : `${f.termMonths} monthly payments`} · {formatZAR(example.monthlyInstallmentCents)}{f.repaymentDays ? ' due' : ' / month'}, total {formatZAR(example.totalRepayableCents)} (cost of credit {formatZAR(example.costOfCreditCents)})
          </div>
        )}
        <details className="rounded-xl border border-line bg-white px-3 py-2">
        <summary className="cursor-pointer text-sm font-semibold text-purple-800">Fees, eligibility & targeting</summary>
        <div className="mt-3 space-y-4">
        <Field label="Description (optional)"><Textarea value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <LocationTargetPicker value={f.locationTarget ?? null} onChange={locationTarget => setF({ ...f, locationTarget })} />
        <div className="grid grid-cols-2 gap-3">
          {slider('initiationFeeCents','Initiation fee',0,200000,100,n=>formatZAR(n,{decimals:false}))}
          {slider('monthlyServiceFeeCents',f.repaymentDays?'Service fee (once)':'Monthly service fee',0,caps.data?.maxMonthlyServiceFeeCents ?? 0,100,n=>formatZAR(n,{decimals:false}))}
        </div>
        <div className="text-xs font-bold uppercase tracking-wide text-muted">Who you lend to</div>
        {slider('incomeMultiple','Income multiple',0,20,1,n=>n+'×')}
        <div className="grid grid-cols-2 gap-3">
          {slider('minMonthlyIncomeCents','Min monthly income',f.incomeMultiple ? Math.min(100000000,f.maxAmountPerUserCents*f.incomeMultiple) : 0,100000000,10000,n=>formatZAR(n,{decimals:false}))}
          {slider('minCreditScore','Min credit score',0,999,1,String)}
          {slider('minAge','Min age',18,f.maxAge,1,String)}
          {slider('maxAge','Max age',f.minAge,100,1,String)}
        </div>
        <Field label="Employment (none selected = any)">
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(EMPLOYMENT_LABELS) as EmploymentStatus[]).map((e) => (
              <Chip key={e} on={f.employmentStatuses.includes(e)} onClick={() => setF({ ...f, employmentStatuses: toggle(f.employmentStatuses, e) })}>{EMPLOYMENT_LABELS[e]}</Chip>
            ))}
          </div>
        </Field>
        <Field label="Provinces (none selected = all)">
          <div className="flex flex-wrap gap-1.5">
            {PROVINCES.map((p) => (
              <Chip key={p} on={f.provinces.includes(p)} onClick={() => setF({ ...f, provinces: toggle(f.provinces, p) })}>{p}</Chip>
            ))}
          </div>
        </Field>
        </div>
        </details>
        {reach && (
          <div className="flex items-center gap-2 rounded-xl bg-brand-soft px-3 py-2 text-sm">
            <Users className="h-4 w-4" /> <b>{reach.eligibleConsumers}</b> of {reach.totalConsumers} verified shoppers match these criteria (before affordability)
          </div>
        )}
        {save.error && <Alert tone="red">{save.error}</Alert>}
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" disabled={activationBlocked || f.suspended} checked={!activationBlocked && !f.suspended && (f.active ?? true)} onChange={e => setF({ ...f, active: e.target.checked })} /> Make this offer active when saved</label>
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button loading={save.loading} disabled={f.name.trim().length<2 || allocation<5000 || f.maxAmountPerUserCents>amountMax || f.minMonthlyIncomeCents>100000000} onClick={() => save.run()}>Save offer</Button>
      </div>
    </Modal>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className={cx('rounded-full border px-2.5 py-1 text-xs font-medium transition', on ? 'border-ink bg-ink text-white' : 'border-line bg-white hover:border-ink/40')}>
      {children}
    </button>
  );
}
