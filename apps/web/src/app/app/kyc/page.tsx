'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { EMPLOYMENT_LABELS, EmploymentStatus, formatZAR, parseSaId, PROVINCES } from '@xtra/shared';
import { SaIdDetails } from '@/components/SaIdDetails';
import { Alert, Button, Card, Field, Input, Loading, MoneyInput, PageHeader, Select, StatusBadge, useAction, useApi, useAuth, useToast } from '@xtra/ui';

export default function KycPage() {
  const { me, client, refreshMe } = useAuth();
  const router = useRouter();
  const profile = useApi(c => c.request<{ identityNumber: string; identityType: string; province: string; employment: EmploymentStatus | ''; income: number | null; expenses: number | null }>('GET', '/me/service-profile'));
  const initialized = useRef(false);
  const toast = useToast();
  const k = me?.kyc;
  const [idNumber, setIdNumber] = useState(k?.idNumber ?? '');
  const [province, setProvince] = useState(k?.province ?? 'Gauteng');
  const [employment, setEmployment] = useState<EmploymentStatus>(k?.employmentStatus ?? 'EMPLOYED_FULL_TIME');
  const [employer, setEmployer] = useState(k?.employerName ?? '');
  const [income, setIncome] = useState<number | null>(k?.monthlyIncomeCents ?? null);
  const [expenses, setExpenses] = useState<number | null>(k?.monthlyExpensesCents ?? null);
  const [consent, setConsent] = useState(false);
  useEffect(() => { const draftId = sessionStorage.getItem('xc.pendingIdNumber'); if (draftId && !k?.idNumber) setIdNumber(draftId); }, [k?.idNumber]);
  useEffect(() => { const p = profile.data; if (!p || initialized.current) return; initialized.current = true; if (p.identityType === 'ID' && p.identityNumber) setIdNumber(p.identityNumber); if (p.province) setProvince(p.province); if (p.employment) setEmployment(p.employment); if (p.income !== null) setIncome(p.income); if (p.expenses !== null) setExpenses(p.expenses); }, [profile.data]);

  const id = idNumber.length === 13 ? parseSaId(idNumber) : null;
  const submit = useAction(async () => {
    const p = await client.consumer.submitKyc({
      idNumber,
      province,
      employmentStatus: employment,
      employerName: employer || undefined,
      monthlyIncomeCents: income ?? 0,
      monthlyExpensesCents: expenses ?? 0,
      consentCreditCheck: consent,
    });
    sessionStorage.removeItem('xc.pendingIdNumber');
    await refreshMe();
    toast(p.status === 'VERIFIED' ? 'Verified! Your XTRA-CASH card is ready.' : 'Submitted for review');
    const requested = new URLSearchParams(window.location.search).get('next');
    router.push(requested && /^\/app(?:\/|\?|$)/.test(requested) && !requested.includes('\\') ? requested : '/app');
  });

  if (profile.loading) return <Loading />;
  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Set up your card" subtitle="We reuse details already on your account. Confirm your current income and expenses to request card-credit verification." actions={k && <StatusBadge status={k.status} />} />
      <Card>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit.run();
          }}
        >
          <Field label="South African ID number" error={id && !id.valid ? id.reason : undefined} hint={profile.data?.identityNumber ? 'Reused from your account; identity changes need support.' : '13 digits'}>
            {profile.data?.identityNumber && id?.valid ? <p className="rounded-xl bg-surface p-3 text-sm">Document ending {idNumber.slice(-4)}</p> : <Input inputMode="numeric" maxLength={13} value={idNumber} onChange={(e) => setIdNumber(e.target.value.replace(/\D/g, ''))} disabled={k?.status === 'VERIFIED'} required />}
          </Field>
          <SaIdDetails value={idNumber} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Province">
              <Select value={province} onChange={(e) => setProvince(e.target.value)}>
                {PROVINCES.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </Select>
            </Field>
            <Field label="Employment">
              <Select value={employment} onChange={(e) => setEmployment(e.target.value as EmploymentStatus)}>
                {Object.entries(EMPLOYMENT_LABELS).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="Employer / business name (optional)">
            <Input value={employer} onChange={(e) => setEmployer(e.target.value)} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Monthly income (after tax)">
              <MoneyInput cents={income} onCents={setIncome} required />
            </Field>
            <Field label="Monthly expenses" hint="Rent, transport, food, other debt">
              <MoneyInput cents={expenses} onCents={setExpenses} required />
            </Field>
          </div>
          {income != null && expenses != null && (
            <div className="rounded-xl bg-surface px-3 py-2 text-sm">
              Money left each month: <span className="font-semibold">{formatZAR(income - expenses)}</span>
            </div>
          )}
          <label className={`flex cursor-pointer items-start gap-3 rounded-2xl border-2 p-4 text-sm transition-colors ${consent ? 'border-violet-600 bg-violet-50' : 'border-violet-200 bg-white hover:border-violet-400'}`}>
            <input id="credit-report-consent" type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} aria-required="true" className="mt-0.5 h-6 w-6 shrink-0 cursor-pointer appearance-auto rounded accent-violet-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-700" />
            <span className="min-w-0 text-ink">
              <span className="block font-bold">Credit report consent</span>
              <span className="mt-1 block leading-relaxed text-ink/80">I confirm my income and expenses are current and consent to XTRA-CASH and its partner credit providers requesting my credit report from a registered credit bureau. A check runs when available; my request remains subject to review.</span>
            </span>
          </label>
          {submit.error && <Alert tone="red">{submit.error}</Alert>}
          <Button className="w-full" size="lg" loading={submit.loading} disabled={!consent || !id?.valid}>
            {k ? 'Update and re-check offers' : 'Verify and see my offers'}
          </Button>
        </form>
      </Card>
    </div>
  );
}

