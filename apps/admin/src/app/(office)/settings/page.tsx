'use client';
import { useEffect, useState } from 'react';
import type { PlatformSettings } from '@xtra/shared';
import { LoanPolicySettings } from './LoanPolicy';
import { Alert, Button, Card, Field, Input, Loading, MoneyInput, PageHeader, useAction, useApi, useAuth, useToast } from '@xtra/ui';

type WalletDepositConfig = { bankName: string; accountName: string; accountNumber: string; branchCode: string; referenceInstructions: string };
const emptyDepositConfig: WalletDepositConfig = { bankName: '', accountName: '', accountNumber: '', branchCode: '', referenceInstructions: 'Use your unique XTRA-CASH deposit reference.' };

export default function SettingsPage() {
  const { me, client } = useAuth();
  const toast = useToast();
  const settings = useApi((c) => c.admin.settings());
  const depositSettings = useApi(c => c.request<WalletDepositConfig | null>('GET', '/admin/wallet/deposit-settings'));
  const [s, setS] = useState<PlatformSettings | null>(null);
  const [depositConfig, setDepositConfig] = useState<WalletDepositConfig>(emptyDepositConfig);
  useEffect(() => { if (settings.data) setS(settings.data); }, [settings.data]);
  useEffect(() => { if (depositSettings.data) setDepositConfig(depositSettings.data); }, [depositSettings.data]);
  const save = useAction(async () => {
    const r = await client.admin.saveSettings(s!);
    setS(r);
    toast('Settings saved');
  });
  const saveDepositSettings = useAction(async () => {
    const result = await client.request<{ details: WalletDepositConfig }>('PUT', '/admin/wallet/deposit-settings', depositConfig);
    setDepositConfig(result.details);
    toast('Wallet deposit account saved');
  });
  if (!s) return <Loading />;
  const canEdit = me?.roles.includes('SUPER_ADMIN');
  const pct = (k: keyof PlatformSettings, label: string, hint?: string) => (
    <Field label={label} hint={hint}>
      <div className="relative">
        <Input type="number" step="0.01" disabled={!canEdit} value={(s[k] as number) / 100} onChange={(e) => setS({ ...s, [k]: Math.round(Number(e.target.value) * 100) })} />
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted">%</span>
      </div>
    </Field>
  );
  const money = (k: keyof PlatformSettings, label: string, hint?: string) => (
    <Field label={label} hint={hint}>
      <MoneyInput disabled={!canEdit} cents={s[k] as number} onCents={(c) => setS({ ...s, [k]: c ?? 0 })} />
    </Field>
  );
  return (
    <div className="space-y-6">
      <PageHeader title="Platform settings" subtitle="Responsible-lending guardrails, fees and commissions." actions={canEdit && <Button loading={save.loading} onClick={() => save.run()}>Save changes</Button>} />
      {!canEdit && <Alert tone="blue">Only super-admins can change the financial settings below.</Alert>}
      <Alert tone="amber" title="Compliance">Caps must reflect the current National Credit Act regulations. Confirm with your compliance officer before changing them.</Alert>
      {save.error && <Alert tone="red">{save.error}</Alert>}
      <Card>
        <h2 className="mb-4 font-bold">Responsible lending</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Default data-vault probation" hint="Default profile-building period. Applicants can still submit after the four-pillar validation and may leave gaps pending for lender review.">
            <div className="relative"><Input type="number" min={0} max={365} step={1} disabled={!canEdit} value={s.applicantProbationDays} onChange={(e) => setS({ ...s, applicantProbationDays: Math.max(0, Math.min(365, Math.round(Number(e.target.value) || 0))) })} /><span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted">days</span></div>
          </Field>
          {pct('affordabilityRatioBps', 'Affordability ratio', 'Share of (income − expenses) that XTRA-CASH installments may use')}
          {pct('maxRateBps', 'Max interest per month')}
          {money('maxMonthlyServiceFeeCents', 'Max monthly service fee')}
        </div>
      </Card>
      <Card>
        <h2 className="mb-4 font-bold">Revenue</h2>

        <div className="grid gap-4 sm:grid-cols-3">
          {pct('platformShareBps', 'Platform share of repayments')}
          {money('assistedAccreditationFeeCents', 'Assisted accreditation fee')}
        </div>
        <div className="mt-4">
          <Field label="Platform bank details (shown to lenders loading funds)">
            <Input disabled={!canEdit} value={s.platformBankDetails} onChange={(e) => setS({ ...s, platformBankDetails: e.target.value })} />
          </Field>
        </div>
      </Card>
      <LoanPolicySettings />
      <Card className="space-y-4">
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
        {canEdit && <Button loading={saveDepositSettings.loading} disabled={!depositConfig.bankName.trim() || !depositConfig.accountName.trim() || !depositConfig.accountNumber.trim() || !depositConfig.branchCode.trim()} onClick={() => saveDepositSettings.run()}>Save deposit account</Button>}
      </Card>
      <Card>
        <h2 className="mb-4 font-bold">Affiliate commissions</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {money('commissionConsumerActivationCents', 'Per shopper verified')}
          {money('commissionLenderAccreditedCents', 'Per lender accredited')}
          {pct('commissionLoanOriginationBps', 'Share of credit used')}
          {money('minPayoutCents', 'Minimum payout')}
        </div>
      </Card>
    </div>
  );
}
