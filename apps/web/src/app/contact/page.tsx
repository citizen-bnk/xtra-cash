import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowUpRight, Headset, Handshake, ReceiptText, ShieldAlert, MessageSquareWarning } from 'lucide-react';
import { Card, Logo } from '@xtra/ui';

export const metadata: Metadata = {
  title: 'Contact XTRA-CASH',
  alternates: { canonical: 'https://xtra-cash.com/contact' },
  description: 'Reach the right XTRA-CASH team for support, partnerships, finance, complaints or security reports.',
};

const contacts = [
  { label: 'Customer support', email: 'support@xtra-cash.com', detail: 'Login help, how-to questions and assistance with an existing request.', icon: Headset },
  { label: 'Partnerships', email: 'partners@xtra-cash.com', detail: 'Microlender, payment-provider and integration enquiries.', icon: Handshake },
  { label: 'Finance & reconciliation', email: 'finance@xtra-cash.com', detail: 'Supplier invoices, billing questions and settlement discrepancies.', icon: ReceiptText },
  { label: 'Formal complaints', email: 'complaints@xtra-cash.com', detail: 'Complaints and disputes that need a case reference and written response.', icon: MessageSquareWarning },
  { label: 'Security reports', email: 'security@xtra-cash.com', detail: 'Report phishing, suspected account compromise or a security vulnerability. Never include passwords, PINs or verification codes.', icon: ShieldAlert },
];

export default function ContactPage() {
  return <main className="mx-auto min-h-screen max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
    <Link href="/" aria-label="XTRA-CASH home" className="inline-flex"><Logo /></Link>
    <header className="mt-8 max-w-2xl"><p className="text-sm font-bold uppercase tracking-[.16em] text-brand-purple">We’re here to help</p><h1 className="mt-2 font-display text-4xl font-black">Contact XTRA-CASH</h1><p className="mt-3 text-muted">Choose the right team so your message reaches the people who can help.</p></header>
    <section className="mt-7 grid gap-3 sm:grid-cols-2" aria-label="XTRA-CASH contact teams">
      {contacts.map(({ label, email, detail, icon: Icon }) => <Card key={email} className="flex min-h-40 flex-col gap-3">
        <div className="flex items-start gap-3"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-[#f3e7fb] text-brand-purple"><Icon className="h-5 w-5" /></span><div><h2 className="font-bold">{label}</h2><p className="mt-1 text-sm text-muted">{detail}</p></div></div>
        <a className="mt-auto inline-flex min-h-10 items-center gap-2 self-start rounded-full border border-brand-purple/30 px-4 text-sm font-bold text-brand-purple hover:bg-[#f8f1fc]" href={`mailto:${email}`}>{email}<ArrowUpRight className="h-4 w-4" /></a>
      </Card>)}
    </section>
    <p className="mt-5 text-sm text-muted">Represent a registered credit provider? <Link href="/lender-software" className="font-semibold text-brand-purple underline">Explore XTRA-CASH lender software</Link> before contacting our partnerships team.</p>
    <aside className="mt-5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950"><b>Payment safety:</b> verify any change to XTRA-CASH bank instructions through a separate, trusted channel. Do not email passwords, PINs, one-time codes or full card security details.</aside>
    <p className="mt-5 text-sm text-muted">For a privacy access or correction request, sign in and choose <Link href="/login" className="font-semibold text-brand-purple underline">Help &amp; Support</Link> so the request can be associated with your account. Provider and regulatory due-diligence contacts are shared directly with relevant counterparties.</p>
  </main>;
}
