import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, ClipboardList, FileCheck, FolderOpen, ShieldCheck } from 'lucide-react';
import { Card, Logo } from '@xtra/ui';

export const metadata: Metadata = {
  title: 'Loan management software for South African microlenders',
  description: 'Explore XTRA-CASH lender software for registered South African credit providers: digital loan applications, lender onboarding, lending criteria and loan book management.',
  alternates: { canonical: 'https://xtra-cash.com/lender-software' },
};

const workflows = [
  {
    title: 'Lender onboarding',
    detail: 'Create an organisation profile, submit the required business and registration documents, and track the accreditation review before using lender operations.',
    icon: FileCheck,
  },
  {
    title: 'Digital loan applications',
    detail: 'Use a lender workspace to review applications and track their status. Your lending business remains responsible for assessing affordability and deciding whether to offer credit.',
    icon: ClipboardList,
  },
  {
    title: 'Lending criteria and products',
    detail: 'Manage lending offers and configure eligibility criteria for your products. XTRA-CASH supports the workflow; the registered lender sets the terms and is responsible for its own credit decisions.',
    icon: ShieldCheck,
  },
  {
    title: 'Loan book management',
    detail: 'View the status of loans, monitor outstanding balances and repayments, and identify applications or overdue loans requiring attention from your team.',
    icon: FolderOpen,
  },
];

export default function LenderSoftwarePage() {
  return (
    <main className="mx-auto min-h-screen max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
      <Link href="/" aria-label="XTRA-CASH home" className="inline-flex"><Logo /></Link>
      <header className="mt-8 overflow-hidden rounded-3xl bg-gradient-to-br from-[#32144e] via-[#5c2394] to-[#a617d3] p-7 text-white sm:p-12">
        <p className="text-sm font-bold uppercase tracking-[.16em] text-white/80">XTRA-CASH for lenders</p>
        <h1 className="mt-3 max-w-3xl font-display text-4xl font-black leading-tight sm:text-5xl">Loan management software for South African microlenders</h1>
        <p className="mt-4 max-w-2xl text-lg text-white/90">A fintech platform designed to help independent, registered credit providers organise digital loan applications, manage loan records and coordinate their lending workflows.</p>
        <Link href="/contact" className="mt-7 inline-flex min-h-12 items-center gap-2 rounded-full bg-white px-5 py-3 font-bold text-[#32144e] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">Discuss a lender partnership <ArrowRight aria-hidden="true" className="h-5 w-5"/></Link>
        <p className="mt-4 text-sm text-white/80">Lender access is by invitation and subject to onboarding and review.</p>
      </header>
      <section aria-labelledby="workflows" className="mt-10">
        <h2 id="workflows" className="font-display text-3xl font-bold">A workspace for your lending business</h2>
        <p className="mt-3 max-w-3xl text-muted">Whether you are moving away from spreadsheets or exploring a more organised digital lending process, these are the workflows the XTRA-CASH lender workspace is designed to support.</p>
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {workflows.map(({title, detail, icon: Icon}) => <Card key={title} className="flex gap-4 p-5">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-[#f3e7fb] text-brand-purple"><Icon aria-hidden="true" className="h-6 w-6"/></span>
            <div><h3 className="text-lg font-bold">{title}</h3><p className="mt-2 text-sm text-muted">{detail}</p></div>
          </Card>)}
        </div>
      </section>
      <section aria-labelledby="responsibility" className="mt-10 rounded-3xl border border-line bg-surface p-6 sm:p-8">
        <h2 id="responsibility" className="font-display text-2xl font-bold">The lender remains the credit provider</h2>
        <p className="mt-3 max-w-3xl text-muted">XTRA-CASH supplies software, not credit under this lender-platform offering. An independent registered lender is responsible for the loan agreement, credit assessment, applicable disclosures and its regulatory obligations. Payment and collection arrangements require separate lender and payment-provider approval. Software access does not replace registration or approval by the relevant authorities or service providers.</p>
      </section>
      <section aria-labelledby="questions" className="mt-10">
        <h2 id="questions" className="font-display text-3xl font-bold">Frequently asked questions</h2>
        <dl className="mt-5 divide-y divide-line rounded-2xl border border-line bg-white px-5 sm:px-7">
          <div className="py-5"><dt className="font-semibold">Who is the platform intended for?</dt><dd className="mt-2 text-sm text-muted">South African microlenders and other independent registered credit providers looking for software to support their own lending operations. Access is reviewed before it is enabled.</dd></div>
          <div className="py-5"><dt className="font-semibold">Is XTRA-CASH the lender?</dt><dd className="mt-2 text-sm text-muted">Not under this software offering. The independent registered lender is the credit provider and the customer's contracting party for any loan.</dd></div>
          <div className="py-5"><dt className="font-semibold">Does joining automatically enable payouts and collections?</dt><dd className="mt-2 text-sm text-muted">No. Processing depends on the lender's approved arrangements with its payment service providers. Availability and permitted services must be confirmed before activation.</dd></div>
          <div className="py-5"><dt className="font-semibold">How can I discuss onboarding?</dt><dd className="mt-2 text-sm text-muted">Contact our partnerships team to discuss your business, existing registrations and which software workflows fit your requirements. There is no need to send sensitive personal or customer information with your first enquiry.</dd></div>
        </dl>
      </section>
      <aside className="mt-10 rounded-3xl bg-ink p-6 text-white sm:p-8">
        <h2 className="font-display text-2xl font-bold">Explore a partnership</h2>
        <p className="mt-3 text-white/80">Tell us about your registered lending business and the workflows you want to digitise.</p>
        <Link href="/contact" className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-full bg-white px-5 py-2 font-bold text-ink focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">Contact XTRA-CASH <ArrowRight aria-hidden="true" className="h-4 w-4"/></Link>
      </aside>
      <footer className="mt-8 text-sm text-muted"><Link href="/" className="font-semibold text-brand-purple underline">XTRA-CASH home</Link> · <Link href="/contact" className="font-semibold text-brand-purple underline">Contact us</Link></footer>
    </main>
  );
}
