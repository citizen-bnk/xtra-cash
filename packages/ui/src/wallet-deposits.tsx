'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { Banknote, Building2, ChevronDown, CreditCard, FileText, Landmark, Plus, Search, ShieldCheck, Smartphone, X } from 'lucide-react';
import { formatZAR, type WalletFundingTerms } from '@xtra/shared';
import { useApi, useAuth } from './api';
import { CelebrationEffects } from './celebration-effects';
import { Alert, Button, Card, Field, Input, Modal, MoneyInput, StatusBadge } from './components';

type Deposit = { id: string; amount_cents: number; reference: string; proof_reference?: string; proof_received?: boolean; proof_count?: number; status: string; note?: string; first_name?: string; last_name?: string };
export type WalletTopUpSuccess = { title: string; amountCents: number; reference: string; proofReference?: string; proofInbox?: string; message: string };
type Method = 'EFT' | 'CARD' | 'BANK' | 'DEBIT_CHECK' | 'PAYSHAP';
type WalletDetails = {
  bankDetails: string | null;
  fundingTerms: WalletFundingTerms;
  bankProofAvailable?: boolean;
  depositReference: string;
  referenceSource: string;
  proofInbox?: string;
  deposits: Deposit[];
};
type BankOption = { code: string; name: string };
type BankLinkRequest = { id: string; bank_code: string; status: string; created_at: string };
type Beneficiary = { id: string; bankCode: string; last4: string; status: string; verifiedAt?: string | null };

const presets = [5000, 10000, 20000];
const formatWholeZAR = (cents: number) => formatZAR(cents).replace(/[,.]00$/, '');
const methods: { key: Method; label: string; icon: typeof Banknote }[] = [
  { key: 'EFT', label: 'EFT', icon: Landmark }, { key: 'CARD', label: 'Card', icon: CreditCard },
  { key: 'BANK', label: 'Bank', icon: Building2 }, { key: 'DEBIT_CHECK', label: 'Debit', icon: ShieldCheck },
  { key: 'PAYSHAP', label: 'PayShap', icon: Smartphone },
];

export function WalletTopUp({ onComplete, onlyBankLink = false, requestId }: { onComplete?: (success?: WalletTopUpSuccess) => void; onlyBankLink?: boolean; requestId?: string | null }) {
  const { client } = useAuth();
  const data = useApi(c => c.request<WalletDetails>('GET', '/me/wallet/deposits'));
  const wallet = useApi(c => c.request<{ beneficiaries: Beneficiary[]; bankLinkRequests: BankLinkRequest[] }>('GET', '/wallet'));
  const banks = useApi(c => c.request<BankOption[]>('GET', '/wallet/banks'));
  const [amount, setAmount] = useState<number | null>(null);
  const [addTenPercent, setAddTenPercent] = useState(true);
  const [acceptedTermsVersion, setAcceptedTermsVersion] = useState<string>();
  const termsVersion = data.data?.fundingTerms?.version;
  const termsAccepted = !!termsVersion && acceptedTermsVersion === termsVersion;
  const [pendingExpanded, setPendingExpanded] = useState(false);
  const [detailsExpanded, setDetailsExpanded] = useState(false);
  const [step, setStep] = useState<1 | 2>(1);
  const [method, setMethod] = useState<Method>('EFT');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [successAmount, setSuccessAmount] = useState(0);
  const [successReference, setSuccessReference] = useState('');
  const [successProofReference, setSuccessProofReference] = useState('');
  const [successInbox, setSuccessInbox] = useState('pop@xtra-cash.com');
  const [successTitle, setSuccessTitle] = useState('Request ready');
  const [successMessage, setSuccessMessage] = useState('');
  const [bankModal, setBankModal] = useState(false);
  const [bankSearch, setBankSearch] = useState('');
  const [selectedBankCode, setSelectedBankCode] = useState('');
  const [bankBusy, setBankBusy] = useState(false);
  const key = useRef('');
  const onCompleteRef = useRef(onComplete);
  useEffect(() => { onCompleteRef.current = onComplete; }, [onComplete]);
  useEffect(() => { if (onlyBankLink) setBankModal(true); }, [onlyBankLink]);
  useEffect(() => {
    const request = requestId ? wallet.data?.bankLinkRequests?.find(item => item.id === requestId) : null;
    if (request) setSelectedBankCode(request.bank_code);
  }, [requestId, wallet.data]);
  const requestedCents = amount ? Math.round(amount) : 0;
  const extraCents = addTenPercent ? Math.round(requestedCents * 0.1) : 0;
  const dueCents = requestedCents + extraCents;
  const pending = (data.data?.deposits ?? []).filter(item => item.status === 'PENDING');
  const pendingCents = pending.reduce((sum, item) => sum + Number(item.amount_cents), 0);
  const totalToPayCents = pendingCents + dueCents;
  const savedBanks = wallet.data?.beneficiaries ?? [];

  const closeSuccess = useCallback(() => {
    setSuccess(false);
    if (onCompleteRef.current) onCompleteRef.current();
    else { setBankModal(false); setStep(1); setAmount(null); setAddTenPercent(true); setAcceptedTermsVersion(undefined); }
  }, []);
  useEffect(() => {
    if (!success) return;
    const timer = window.setTimeout(closeSuccess, 4200);
    return () => window.clearTimeout(timer);
  }, [success, closeSuccess]);

  function addPreset(cents: number) {
    setAmount(current => (current ?? 0) + cents);
    key.current = '';
  }
  function next() {
    if (dueCents < 100 || totalToPayCents > 10000000) return;
    setError(''); setDetailsExpanded(false); setStep(2);
  }
  async function requestEft() {
    if (dueCents < 100 || totalToPayCents > 10000000 || !termsAccepted || busy) return;
    setBusy(true); setError('');
    try {
      key.current ||= crypto.randomUUID();
      const created = await client.request<Deposit>('POST', '/me/wallet/deposits', { amountCents: dueCents, clientKey: key.current, termsAccepted: true, termsVersion });
      setSuccessAmount(created.amount_cents);
      setSuccessReference(created.reference);
      setSuccessProofReference(created.proof_reference || '');
      setSuccessInbox(data.data?.proofInbox || 'pop@xtra-cash.com');
      setSuccessTitle('EFT request created');
      const proofMessage = 'Funds remain pending until the bank confirms the transfer. This may take up to 24 hours.';
      setSuccessMessage(proofMessage);
      if (onCompleteRef.current) onCompleteRef.current({ title: 'EFT request created', amountCents: created.amount_cents, reference: created.reference, proofReference: created.proof_reference, proofInbox: data.data?.proofInbox || 'pop@xtra-cash.com', message: proofMessage });
      else setSuccess(true);
      void data.reload();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not create your deposit request.'); }
    finally { setBusy(false); }
  }
  async function requestBankLink() {
    if (!selectedBankCode || bankBusy) return;
    setBankBusy(true); setError('');
    try {
      const result = await client.request<BankLinkRequest>('POST', '/wallet/link-requests', { bankCode: selectedBankCode });
      const bank = banks.data?.find(item => item.code === result.bank_code);
      setSuccessAmount(0); setSuccessReference('');
      setSuccessTitle('Bank link request saved');
      setSuccessMessage(`${bank?.name ?? 'Your bank'} is on your pending list. We’ll notify you when you can securely continue linking it.`);
      setBankModal(false);
      const message = `${bank?.name ?? 'Your bank'} is on your pending list. We’ll notify you when you can securely continue linking it.`;
      setSuccessMessage(message);
      if (onCompleteRef.current) onCompleteRef.current({ title: 'Bank link request saved', amountCents: 0, reference: '', message });
      else setSuccess(true);
      await wallet.reload();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save your bank link request.'); }
    finally { setBankBusy(false); }
  }
  async function downloadBankProof() {
    try {
      const blob = await client.blob('/me/wallet/deposit-bank-proof');
      const url = URL.createObjectURL(blob), anchor = document.createElement('a');
      anchor.href = url; anchor.download = 'XTRA-CASH-bank-confirmation'; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch { setError('The bank confirmation could not be downloaded. Try again.'); }
  }

  return <div className="space-y-2.5">
    {onlyBankLink && error && <Alert tone="red">{error}</Alert>}
    <div className={onlyBankLink ? 'hidden' : 'space-y-2.5'}>
    {(error || data.error) && <Alert tone="red">{error || data.error}</Alert>}
    {data.loading && !data.data && <p className="text-sm text-muted">Loading top-up options…</p>}
    {step === 1 && <>
      <Card className="space-y-4 p-4 pb-8">
        <h2 className="text-base font-extrabold">How much do you need?</h2>
        <div className="relative">
          <MoneyInput wholeRand cents={amount} onCents={value => { setAmount(value); key.current = ''; }} aria-label="How much do you need?" placeholder="Enter amount" className="pr-11" />
          {amount !== null && <button type="button" aria-label="Clear amount" onClick={() => { setAmount(null); key.current = ''; }} className="absolute right-2 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full text-muted hover:bg-brand-soft hover:text-brand-dark"><X className="h-4 w-4" /></button>}
        </div>
        <div className="ml-auto grid w-full grid-cols-3 gap-2 sm:w-3/4">
          {presets.map(cents => <button key={cents} type="button" className="flex min-h-10 items-center justify-center gap-1 rounded-full border border-violet-200 bg-white px-2 text-xs font-bold text-ink shadow-sm" onClick={() => addPreset(cents)}>
            <Plus className="h-3.5 w-3.5 shrink-0 text-brand-purple" />{formatWholeZAR(cents)}
          </button>)}
        </div>
        <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold">
          <input type="checkbox" checked={addTenPercent} onChange={event => setAddTenPercent(event.target.checked)} className="h-5 w-5 shrink-0 cursor-pointer accent-brand-purple focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-purple" />
          <span>Add 10% to your request</span>
        </label>
        {pendingCents > 0 && <PendingSummary pending={pending} amountCents={pendingCents} proofInbox={data.data?.proofInbox} expanded={pendingExpanded} onToggle={() => setPendingExpanded(value => !value)} />}
        <Button className="w-full whitespace-nowrap text-[clamp(.75rem,3.2vw,.95rem)]" disabled={dueCents < 100 || totalToPayCents > 10000000} onClick={next}>Continue · {formatWholeZAR(totalToPayCents)}</Button>
      </Card>
    </>}

    {step === 2 && <div className="space-y-2.5">
      {pendingCents > 0 && <PendingSummary pending={pending} amountCents={pendingCents} proofInbox={data.data?.proofInbox} expanded={pendingExpanded} onToggle={() => setPendingExpanded(value => !value)} />}
      <div className="grid grid-cols-5 gap-1 rounded-2xl bg-brand-soft/50 p-1">
        {methods.map(({ key: item, label, icon: Icon }) => <button type="button" key={item} aria-pressed={method === item} onClick={() => { setMethod(item); setDetailsExpanded(false); setError(''); }} className={`flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 text-[10px] font-bold ${method === item ? 'bg-white text-brand-dark shadow-sm' : 'text-muted'}`}><Icon className="h-4 w-4" />{label}</button>)}
      </div>

      {method === 'EFT' && <Card className="space-y-2.5 p-3">
        <button type="button" aria-expanded={detailsExpanded} onClick={() => setDetailsExpanded(value => !value)} className="flex w-full items-center gap-2 text-left text-sm font-bold"><Landmark className="h-4 w-4 text-brand-purple" /><span className="flex-1">EFT instructions</span><ChevronDown className={`h-4 w-4 transition-transform ${detailsExpanded ? 'rotate-180' : ''}`} /></button>
        {detailsExpanded && <div className="space-y-2 rounded-xl bg-brand-soft/50 p-3 text-xs">
          <p className="whitespace-pre-wrap">{data.data?.bankDetails || 'Deposit details are being set up.'}</p>
          <div className="flex items-center justify-between gap-2 border-t border-line pt-2"><span>Reference · {data.data?.referenceSource || 'Account'}</span><strong className="truncate font-mono">{data.data?.depositReference || '—'}</strong></div>
          {data.data?.bankProofAvailable && <button type="button" onClick={()=>void downloadBankProof()} className="inline-flex items-center gap-1.5 pt-1 font-bold text-brand-purple"><FileText className="h-4 w-4"/>Download bank confirmation</button>}
        </div>}
        <div className="flex min-w-0 items-center gap-2 border-t border-line pt-2">
          <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-[clamp(.62rem,2.7vw,.75rem)] leading-tight text-ink">
            <input type="checkbox" checked={termsAccepted} disabled={!termsVersion || busy} onChange={event => setAcceptedTermsVersion(event.target.checked ? termsVersion : undefined)} aria-required="true" className="h-5 w-5 shrink-0 cursor-pointer accent-violet-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-700" />
            <span>I agree to <Link href="/terms#section-3" target="_blank" className="font-bold text-violet-800 underline">funding terms</Link></span>
          </label>
          <Button className="shrink-0 whitespace-nowrap px-3 text-[clamp(.68rem,2.9vw,.85rem)]" loading={busy} disabled={!termsAccepted || !data.data?.bankDetails || totalToPayCents > 10000000} onClick={() => void requestEft()}>Pay {formatWholeZAR(totalToPayCents)}</Button>
        </div>
      </Card>}

      {method === 'CARD' && <UnavailableMethod icon={<CreditCard className="h-4 w-4" />} label="Card payments are not active yet." />}

      {method === 'BANK' && <Card className="space-y-2.5 p-3">
        <div className="flex items-center gap-2 text-sm font-bold"><Building2 className="h-4 w-4 text-brand-purple" /><span>Bank accounts</span></div>
        {savedBanks.length ? savedBanks.map(item => <div key={item.id} className="flex items-center justify-between rounded-xl border border-line px-3 py-2 text-sm"><span>{item.bankCode} ···· {item.last4}</span><StatusBadge status={item.status} /></div>) : <p className="text-sm text-muted">No linked accounts.</p>}
        {(wallet.data?.bankLinkRequests ?? []).map(request => <div key={request.id} className="flex items-center gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs"><span className="min-w-0 flex-1 truncate">{banks.data?.find(item => item.code === request.bank_code)?.name ?? request.bank_code}</span><StatusBadge status="PENDING" /><button type="button" className="font-bold text-brand-purple" onClick={() => { setSelectedBankCode(request.bank_code); setBankModal(true); }}>Resume</button></div>)}
        <Button variant="secondary" className="w-full" onClick={() => { setBankSearch(''); setSelectedBankCode(''); setBankModal(true); }}><Plus className="mr-1.5 h-4 w-4" /> Request bank link</Button>
        <button type="button" aria-expanded={detailsExpanded} onClick={() => setDetailsExpanded(value => !value)} className="flex w-full items-center justify-between border-t border-line pt-2 text-left text-xs text-muted">Linking does not move money<ChevronDown className={`h-4 w-4 transition-transform ${detailsExpanded ? 'rotate-180' : ''}`} /></button>
        {detailsExpanded && <p className="text-xs text-muted">Your request is saved securely. We’ll notify you when secure bank connection is ready. No account credentials are collected in this request.</p>}
      </Card>}

      {method === 'DEBIT_CHECK' && <UnavailableMethod icon={<ShieldCheck className="h-4 w-4" />} label="Debit checks are not active yet." />}

      {method === 'PAYSHAP' && <UnavailableMethod icon={<Smartphone className="h-4 w-4" />} label="PayShap requests are not active yet." />}
      <Button variant="secondary" className="w-full" onClick={() => { setStep(1); setError(''); }}>Back</Button>
    </div>}
    </div>
    <Modal open={bankModal} onClose={() => { if (onlyBankLink) onCompleteRef.current?.(); else setBankModal(false); }} title="Request bank link">
      <div className="space-y-3">
        <p className="text-sm text-muted">Choose your bank. You can finish the secure connection later.</p>
        <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" /><Input value={bankSearch} onChange={event => setBankSearch(event.target.value)} placeholder="Search South African banks" aria-label="Search South African banks" className="pl-9" /></div>
        <div className="max-h-[42vh] space-y-1 overflow-y-auto rounded-xl border border-line p-1">
          {(banks.data ?? []).filter(bank => bank.name.toLowerCase().includes(bankSearch.trim().toLowerCase())).map(bank => <button type="button" key={bank.code} aria-pressed={selectedBankCode === bank.code} onClick={() => setSelectedBankCode(bank.code)} className={`w-full rounded-lg px-3 py-2.5 text-left text-sm ${selectedBankCode === bank.code ? 'bg-brand-soft font-bold text-brand-dark' : 'hover:bg-surface'}`}>{bank.name}</button>)}
          {!banks.loading && !(banks.data ?? []).some(bank => bank.name.toLowerCase().includes(bankSearch.trim().toLowerCase())) && <p className="p-3 text-sm text-muted">No matching bank. Try another name.</p>}
        </div>
        {banks.error && <Alert tone="amber">The bank list could not load. Please close and retry.</Alert>}
        <Button className="w-full" loading={bankBusy} disabled={!selectedBankCode || bankBusy} onClick={() => void requestBankLink()}>Save request</Button>
      </div>
    </Modal>
    <Modal open={success} onClose={closeSuccess} title={successTitle}>
      <div className="relative isolate overflow-hidden rounded-2xl bg-[linear-gradient(145deg,#faf5ff,#fff)] px-4 pb-4 pt-20 text-center">
        <CelebrationEffects success chime />
        <p className="mt-2 text-lg font-black text-ink">Success</p>
      {successAmount > 0 && <p className="mt-1 text-sm font-bold text-brand-purple">{formatWholeZAR(successAmount)}</p>}
        {successReference && <p className="mt-1 text-xs font-semibold text-ink">Reference {successReference}</p>}
        {successTitle === 'EFT request created' && successReference && <p className="mt-1 break-all text-xs font-semibold text-ink">Proof: {successInbox || 'pop@xtra-cash.com'} · subject {successProofReference}</p>}
        <p className="mt-1 text-xs text-muted">{successMessage}</p>
      </div>
    </Modal>
  </div>;
}

export function WalletTopUpCelebration({ success, onClose }: { success: WalletTopUpSuccess | null; onClose: () => void }) {
  useEffect(() => {
    if (!success) return;
    const timer = window.setTimeout(onClose, 4200);
    return () => window.clearTimeout(timer);
  }, [success, onClose]);
  return <Modal open={!!success} onClose={onClose} title={success?.title ?? 'Success'}>
    {success && <div className="relative isolate overflow-hidden rounded-2xl bg-[linear-gradient(145deg,#faf5ff,#fff)] px-4 pb-4 pt-20 text-center">
      <CelebrationEffects success chime fullScreen />
      <p className="mt-2 text-lg font-black text-ink">Success</p>
      {success.amountCents > 0 && <p className="mt-1 text-sm font-bold text-brand-purple">{formatWholeZAR(success.amountCents)}</p>}
      {success.reference && <p className="mt-1 text-xs font-semibold text-ink">Reference {success.reference}</p>}
      {success.proofReference && <p className="mt-1 break-all text-xs font-semibold text-ink">Email proof to {success.proofInbox || 'pop@xtra-cash.com'} · subject {success.proofReference}</p>}
      <p className="mt-1 text-xs text-muted">{success.message}</p>
    </div>}
  </Modal>;
}

function PendingSummary({ pending, amountCents, proofInbox, expanded, onToggle }: { pending: Deposit[]; amountCents: number; proofInbox?: string; expanded: boolean; onToggle: () => void }) {
  return <div className="rounded-xl border border-line bg-white px-3 py-2">
    <button type="button" aria-expanded={expanded} onClick={onToggle} className="flex w-full min-w-0 items-center gap-2 text-left text-xs"><Banknote className="h-4 w-4 shrink-0 text-amber-600" /><span className="min-w-0 flex-1 truncate font-semibold">Previous pending</span><strong className="shrink-0 tabular-nums">{formatWholeZAR(amountCents)}</strong><ChevronDown className={`h-4 w-4 shrink-0 text-muted transition-transform ${expanded ? 'rotate-180' : ''}`} /></button>
    {expanded && <div className="mt-2 max-h-36 space-y-2 overflow-y-auto border-t border-line pt-2">{pending.map(item => <div key={item.id} className="space-y-1 text-[11px] text-muted"><div className="flex min-w-0 justify-between gap-3"><span className="truncate">EFT ref · {item.reference}</span><span className="shrink-0 tabular-nums">{formatWholeZAR(item.amount_cents)}</span></div>{item.proof_reference && <p>Proof · {item.proof_received ? 'received' : `email ${proofInbox || 'pop@xtra-cash.com'} · subject ${item.proof_reference}`}</p>}</div>)}</div>}
  </div>;
}

function UnavailableMethod({ icon, label }: { icon: ReactNode; label: string }) {
  return <div className="flex items-center gap-2 rounded-xl border border-line bg-white px-3 py-2.5 text-xs text-muted"><span className="text-brand-purple">{icon}</span><span className="flex-1">{label}</span><span className="rounded-full bg-slate-100 px-2 py-1 font-semibold">Soon</span></div>;
}

export function WalletDepositQueue() {
  const { client } = useAuth();
  const data = useApi(c => c.request<Deposit[]>('GET','/money/wallet/deposits'));
  const [selected, setSelected] = useState('');
  const [bankReference, setBankReference] = useState('');
  const [note, setNote] = useState('');
  const [proofs, setProofs] = useState<{ id: string; name: string; source: string; created_at: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function decide(action: 'CONFIRM' | 'REJECT') {
    setBusy(true); setError('');
    try {
      await client.request('POST','/money/wallet/deposits/'+selected+'/decision',{ action,note,...(action === 'CONFIRM' ? {bankReference} : {}) });
      setSelected(''); await data.reload();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not update the deposit.'); }
    finally { setBusy(false); }
  }
  async function openReview(id: string) {
    setSelected(id); setBankReference(''); setNote(''); setError(''); setProofs([]);
    try { setProofs(await client.request<{ id: string; name: string; source: string; created_at: string }[]>('GET', `/money/wallet/deposits/${id}/proofs`)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load proof files.'); }
  }
  async function openProof(depositId: string, proofId: string) {
    try { const blob = await client.blob(`/money/wallet/deposits/${depositId}/proofs/${proofId}`); const url = URL.createObjectURL(blob); window.open(url, '_blank', 'noopener'); setTimeout(() => URL.revokeObjectURL(url), 60_000); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not open proof file.'); }
  }
  return <Card className="space-y-3"><h2 className="text-lg font-bold">Wallet deposits</h2>
    {(error || data.error) && <Alert tone="red">{error || data.error}</Alert>}
    {data.data?.length === 0 && <p className="text-sm text-muted">No deposits to review.</p>}
    {data.data?.map(item => <div key={item.id} className="space-y-2 border-t border-line py-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm"><span>{item.first_name} {item.last_name} · {item.reference} · {formatZAR(item.amount_cents)}{item.proof_count ? ` · ${item.proof_count} proof file(s)` : ''}</span>
        {item.status === 'PENDING' ? <Button type="button" size="sm" variant="secondary" onClick={() => void openReview(item.id)}>Review</Button> : <StatusBadge status={item.status}/>}</div>
      {selected === item.id && <div className="grid gap-3 rounded-xl bg-surface p-3">
        <div className="space-y-1 text-xs"><p className="font-semibold">Bank reference · {item.reference}</p>{item.proof_reference && <p>Proof code · {item.proof_reference} · {proofs.length ? 'proof received' : 'waiting for email'}</p>}</div>
        {proofs.map(proof => <button key={proof.id} type="button" onClick={() => void openProof(item.id, proof.id)} className="flex items-center justify-between rounded-lg border border-line bg-white px-3 py-2 text-left text-xs"><span className="truncate">{proof.name}</span><span className="ml-3 shrink-0 font-semibold text-brand-purple">View</span></button>)}
        <Field label="Bank transaction reference"><Input value={bankReference} maxLength={150} onChange={event => setBankReference(event.target.value)} /></Field>
        <Field label="Receipt or rejection note"><Input value={note} maxLength={1000} onChange={event => setNote(event.target.value)} /></Field>
        <div className="flex flex-wrap gap-2"><Button loading={busy} disabled={note.trim().length < 3 || bankReference.trim().length < 3} onClick={() => void decide('CONFIRM')}>Confirm receipt and credit</Button><Button variant="secondary" disabled={busy || note.trim().length < 3} onClick={() => void decide('REJECT')}>Reject</Button></div>
      </div>}
    </div>)}
  </Card>;
}
