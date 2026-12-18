'use client';
import { usePathname } from 'next/navigation';
import { Alert, Button, Loading, useApi, type NavItem } from '@xtra/ui';
import { PortalShell } from '@/components/PortalShell';
import { LenderAccountRecovery } from './LenderAccountRecovery';

export function LenderGate({ nav, children, footer }: { nav:NavItem[]; children:React.ReactNode; footer:React.ReactNode }) {
  const path=usePathname();
  const org=useApi(c=>c.lender.org());
  if (org.loading && !org.data) return <Loading/>;
  if (/no lender organisation for this account/i.test(org.error ?? '') || (!org.loading && !org.error && !org.data)) return <LenderAccountRecovery/>;
  if (org.error) return <Alert tone="red">{org.error} <Button variant="secondary" onClick={()=>void org.reload()}>Retry</Button></Alert>;
  const accredited=org.data?.accreditationStatus==='ACCREDITED';
  const allowed=(href:string)=>accredited || href==='/lender' || href==='/lender/accreditation' || href==='/lender/inbox';
  return <PortalShell nav={nav.filter(n=>allowed(n.href))} section="Credit Mall · Lender" footer={footer}>
    {!allowed(path) ? <Alert tone="amber" title="Accreditation required">
      {org.data?.accreditationStatus==='SUSPENDED'?'Your account is suspended. Review your accreditation status.':
        ['SUBMITTED','UNDER_REVIEW'].includes(org.data?.accreditationStatus??'')?'Your accreditation is being reviewed.':
        'Complete accreditation to access lender operations.'}
      <div className="mt-3"><a className="inline-block rounded-lg bg-brand-purple px-3 py-2 font-semibold text-white" href="/lender/accreditation">View accreditation</a></div>
    </Alert> : children}
  </PortalShell>;
}
