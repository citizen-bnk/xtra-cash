'use client';
import { useEffect, useState } from 'react';
import { WALLET_FUNDING_TERMS, type PlatformSettings } from '@xtra/shared';
import { LoanPolicySettings } from './LoanPolicy';
import { SignatureProfile, Alert, Button, Card, Field, Input, Loading, MoneyInput, PageHeader, useAction, useApi, useAuth, useToast } from '@xtra/ui';

type BankProof = { name: string; mimeType: string; uploadedAt: string; status: string; summary: string; extracted: Record<string, unknown> | null; confidenceBps: number; url: string };
type WalletAccountConfig = { bankName: string; accountName: string; accountNumber: string; branchCode: string };
type WalletDepositConfig = WalletAccountConfig & { referenceInstructions: string; proof?: BankProof | null; outgoing?: WalletAccountConfig | null };
const emptyDepositConfig: WalletDepositConfig = { bankName: '', accountName: '', accountNumber: '', branchCode: '', referenceInstructions: 'Use your unique XTRA-CASH deposit reference.' };
const emptyPayoutConfig: WalletAccountConfig = { bankName: '', accountName: '', accountNumber: '', branchCode: '' };

export default function SettingsPage() {
  const { me, client } = useAuth();
  const toast = useToast();
  const settings = useApi((c) => c.admin.settings());
  const depositSettings = useApi(c => c.request<WalletDepositConfig | null>('GET', '/admin/wallet/deposit-settings'));
  const [s, setS] = useState<PlatformSettings | null>(null);
  const [depositConfig, setDepositConfig] = useState<WalletDepositConfig>(emptyDepositConfig);
  const [payoutConfig, setPayoutConfig] = useState<WalletAccountConfig>(emptyPayoutConfig);
  const [proofBusy, setProofBusy] = useState(false);
  useEffect(() => { if (settings.data) setS(settings.data); }, [settings.data]);
  useEffect(() => { if (depositSettings.data) { setDepositConfig(depositSettings.data); setPayoutConfig(depositSettings.data.outgoing ?? emptyPayoutConfig); } }, [depositSettings.data]);
  const save = useAction(async () => {
    const r = await client.admin.saveSettings(s!);
    setS(r);
    toast('Settings saved');
  });
  const saveDepositSettings = useAction(async () => {
    const details = { bankName: depositConfig.bankName, accountName: depositConfig.accountName, accountNumber: depositConfig.accountNumber, branchCode: depositConfig.branchCode, referenceInstructions: depositConfig.referenceInstructions };
    const result = await client.request<{ details: WalletDepositConfig }>('PUT', '/admin/wallet/deposit-settings', details);
    setDepositConfig(result.details);
    toast('Wallet deposit account saved');
  });
  const savePayoutSettings = useAction(async () => {
    const result = await client.request<{details: WalletAccountConfig}>('PUT', '/admin/wallet/deposit-settings/outgoing', payoutConfig);
    setPayoutConfig(result.details);
    toast('Outgoing account saved for internal payment operations');
  });
  async function uploadBankProof(file?: File) {
    if (!file) return;
    const form = new FormData(); form.set('file', file); setProofBusy(true);
    try {
      const result = await client.request<{ proof: BankProof; suggestedDetails: Partial<WalletDepositConfig> | null }>('POST', '/admin/wallet/deposit-settings/proof', form);
      setDepositConfig(current => ({ ...current, ...(result.suggestedDetails ?? {}), proof: result.proof }));
      toast(result.proof.status === 'EXTRACTED_REVIEW_REQUIRED' ? 'Bank details read. Review them against the proof, then save.' : 'Proof saved. Enter and verify the bank details manually.');
    } catch (error) { toast(error instanceof Error ? error.message : 'Could not upload bank proof.'); }
    finally { setProofBusy(false); }
  }
  async function viewBankProof(path: string) {
    try { const blob = await client.blob(path); const url = URL.createObjectURL(blob); window.open(url, '_blank', 'noopener,noreferrer'); setTimeout(() => URL.revokeObjectURL(url), 60000); }
    catch { toast('Could not open the bank proof.'); }
  }
  if (!s) return <Loading />;
  const canEdit = me?.roles.includes('SUPER_ADMIN');
  const pct = (k: keyof PlatformSettings, label: string, hint?: string, min=0, max=100, step=0.1) => {
    const value=(s[k] as number)/100, set=(n:number)=>setS({...s,[k]:Math.round(Math.max(min,Math.min(max,Number.isFinite(n)?n:min))*100)});
    return <Field label={label} hint={`${hint ? hint+' · ' : ''}Range ${min}%–${max}%`}><div className="space-y-1.5"><input aria-label={`${label} slider`} type="range" min={min} max={max} step={step} disabled={!canEdit} value={value} onChange={e=>set(Number(e.target.value))} className="w-full accent-violet-700"/><div className="flex items-center gap-2"><Input type="number" min={min} max={max} step={step} disabled={!canEdit} value={value} onChange={e=>set(Number(e.target.value))} onBlur={e=>set(Number(e.target.value))}/><span className="text-sm text-muted">%</span></div></div></Field>;
  };
  const money = (k: keyof PlatformSettings, label: string, hint?: string, maxCents=10000000) => {
    const value=s[k] as number, bounded=Math.max(0,Math.min(maxCents,value));
    return <Field label={label} hint={`${hint ? hint+' · ' : ''}Range R0–R${(maxCents/100).toLocaleString('en-ZA')}`}><div className="space-y-1.5"><input aria-label={`${label} slider`} type="range" min={0} max={maxCents} step={100} disabled={!canEdit} value={bounded} onChange={e=>setS({...s,[k]:Math.max(0,Math.min(maxCents,Number(e.target.value)))})} className="w-full accent-violet-700"/><MoneyInput disabled={!canEdit} cents={value} onCents={(c) => setS({ ...s, [k]: Math.max(0,Math.min(maxCents,c ?? 0)) })} /></div></Field>;
  };
  const days = <Field label="Default data-vault probation" hint="0–365 days"><div className="space-y-1.5"><input aria-label="Data-vault probation slider" type="range" min={0} max={365} step={1} disabled={!canEdit} value={s.applicantProbationDays} onChange={e=>setS({...s,applicantProbationDays:Number(e.target.value)})} className="w-full accent-violet-700"/><div className="flex items-center gap-2"><Input type="number" min={0} max={365} step={1} disabled={!canEdit} value={s.applicantProbationDays} onChange={e=>setS({...s,applicantProbationDays:Math.max(0,Math.min(365,Math.round(Number(e.target.value)||0)))})}/><span className="text-sm text-muted">days</span></div></div></Field>;
  return (
    <div className="space-y-6">
      <PageHeader title="Platform settings" subtitle="Responsible-lending guardrails, fees and commissions." actions={canEdit && <Button loading={save.loading} onClick={() => save.run()}>Save changes</Button>} />
      <SignatureProfile/>
      {!canEdit && <Alert tone="blue">Only super-admins can change the financial settings below.</Alert>}
      <Alert tone="amber" title="Compliance">Caps must reflect the current National Credit Act regulations. Confirm with your compliance officer before changing them.</Alert>
      {save.error && <Alert tone="red">{save.error}</Alert>}
      <Card>
        <h2 className="mb-4 font-bold">Responsible lending</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          {days}
          {pct('affordabilityRatioBps', 'Affordability ratio', 'Share of (income − expenses) that XTRA-CASH installments may use',5,80,1)}
          {pct('maxRateBps', 'Max interest per month','Compliance officer to confirm current cap',0,20,0.1)}
          {money('maxMonthlyServiceFeeCents', 'Max monthly service fee',undefined,100000)}
        </div>
      </Card>
      <Card>
        <div className="mb-3"><h2 className="font-bold">Outgoing payments · internal only</h2><p className="mt-1 text-sm text-muted">Used as the XTRA-CASH payment source for manual disbursement records. It never appears on customer invoices or deposit requests.</p></div>
        {!canEdit && <Alert tone="blue">Only super-admins can view or change the outgoing account.</Alert>}
        {(savePayoutSettings.error) && <Alert tone="red">{savePayoutSettings.error}</Alert>}
        {canEdit && <>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Bank name"><Input value={payoutConfig.bankName} onChange={e=>setPayoutConfig({...payoutConfig,bankName:e.target.value})} maxLength={100}/></Field>
            <Field label="Account name"><Input value={payoutConfig.accountName} onChange={e=>setPayoutConfig({...payoutConfig,accountName:e.target.value})} maxLength={120}/></Field>
            <Field label="Account number"><Input value={payoutConfig.accountNumber} onChange={e=>setPayoutConfig({...payoutConfig,accountNumber:e.target.value})} maxLength={24} autoComplete="off"/></Field>
            <Field label="Branch code"><Input value={payoutConfig.branchCode} onChange={e=>setPayoutConfig({...payoutConfig,branchCode:e.target.value})} maxLength={12}/></Field>
          </div>
          <Button className="mt-3" loading={savePayoutSettings.loading} disabled={!payoutConfig.bankName.trim()||!payoutConfig.accountName.trim()||!payoutConfig.accountNumber.trim()||!payoutConfig.branchCode.trim()} onClick={()=>savePayoutSettings.run()}>Save outgoing account</Button>
        </>}
      </Card>
      <Card>
        <h2 className="mb-4 font-bold">Revenue</h2>

        <div className="grid gap-4 sm:grid-cols-3">
          {pct('platformShareBps', 'Platform share of repayments',undefined,0,50,0.1)}
          {money('assistedAccreditationFeeCents', 'Assisted accreditation fee',undefined,1000000)}
        </div>
        <div className="mt-4">
          <Field label="Platform bank details (shown to lenders loading funds)">
            <Input disabled={!canEdit} value={s.platformBankDetails} onChange={(e) => setS({ ...s, platformBankDetails: e.target.value })} />
          </Field>
        </div>
      </Card>
      <LoanPolicySettings />
      <Card className="space-y-4">
        <details className="rounded-xl border border-line p-3 text-sm">
          <summary className="cursor-pointer font-semibold">Active wallet funding terms · {WALLET_FUNDING_TERMS.version}</summary>
          {WALLET_FUNDING_TERMS.section.body.map(paragraph => <p key={paragraph} className="mt-2 text-muted">{paragraph}</p>)}
        </details>
        <div><h2 className="font-bold">Customer wallet deposits</h2><p className="mt-1 text-sm text-muted">These details appear on the branded deposit invoice. Top-ups remain pending until staff reconcile the bank transfer.</p></div>
        {!canEdit && <Alert tone="blue">Only super-admins can change the receiving account.</Alert>}
        {(depositSettings.error || saveDepositSettings.error) && <Alert tone="red">{depositSettings.error || saveDepositSettings.error}</Alert>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Bank name"><Input disabled={!canEdit} value={depositConfig.bankName} onChange={e => setDepositConfig({ ...depositConfig, bankName: e.target.value })} maxLength={100} /></Field>
          <Field label="Account name"><Input disabled={!canEdit} value={depositConfig.accountName} onChange={e => setDepositConfig({ ...depositConfig, accountName: e.target.value })} maxLength={120} /></Field>
          <Field label="Account number"><Input disabled={!canEdit} value={depositConfig.accountNumber} onChange={e => setDepositConfig({ ...depositConfig, accountNumber: e.target.value })} maxLength={24} autoComplete="off" /></Field>
          <Field label="Branch code"><Input disabled={!canEdit} value={depositConfig.branchCode} onChange={e => setDepositConfig({ ...depositConfig, branchCode: e.target.value })} maxLength={12} /></Field>
          <Field label="Reference instructions" hint="The customer's unique reference is shown on each invoice."><Input disabled={!canEdit} value={depositConfig.referenceInstructions} onChange={e => setDepositConfig({ ...depositConfig, referenceInstructions: e.target.value })} maxLength={200} /></Field>
        </div>
        {canEdit && <div className="space-y-2 rounded-xl border border-dashed border-line p-3"><div><h3 className="text-sm font-bold">Bank proof</h3><p className="text-xs text-muted">Upload a bank confirmation PDF or image. Fields are extracted for your review; the source file stays private.</p></div><Input type="file" accept="application/pdf,image/jpeg,image/png" disabled={proofBusy} onChange={e=>{void uploadBankProof(e.target.files?.[0]);e.currentTarget.value='';}} aria-label="Upload bank account proof"/>{proofBusy&&<p className="text-xs text-muted">Reading and securely saving…</p>}{depositConfig.proof&&<div className="rounded-lg bg-surface p-3 text-sm"><div className="flex items-center justify-between gap-2"><b>{depositConfig.proof.name}</b><Button size="sm" variant="secondary" onClick={()=>void viewBankProof(depositConfig.proof!.url)}>View proof</Button></div><p className="mt-1 text-xs text-muted">{depositConfig.proof.status.replaceAll('_',' ')} · {Math.round(depositConfig.proof.confidenceBps/100)}% extraction coverage</p><p className="mt-1 text-xs">{depositConfig.proof.summary}</p></div>}</div>}
        {canEdit && <Button loading={saveDepositSettings.loading} disabled={!depositConfig.bankName.trim() || !depositConfig.accountName.trim() || !depositConfig.accountNumber.trim() || !depositConfig.branchCode.trim()} onClick={() => saveDepositSettings.run()}>Save deposit account</Button>}
      </Card>
      <Card>
        <h2 className="mb-4 font-bold">Affiliate commissions</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {money('commissionConsumerActivationCents', 'Per shopper verified')}
          {money('commissionLenderAccreditedCents', 'Per lender accredited')}
          {pct('commissionLoanOriginationBps', 'Share of credit used',undefined,0,10,0.1)}
          {money('minPayoutCents', 'Minimum payout')}
        </div>
      </Card>
    </div>
  );
}
