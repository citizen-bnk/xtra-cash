import Link from 'next/link';

type Section = { title: string; body: string[] };

export function PolicyPage({ title, intro, sections, updated }: { title: string; intro: string; sections: Section[]; updated: string }) {
  return <main className="min-h-dvh bg-[radial-gradient(ellipse_at_top,#651398_0%,#2b0c48_31rem,#f7f3fb_31rem)] px-4 pb-12 pt-8 sm:px-6 sm:pt-12">
    <div className="mx-auto max-w-3xl">
      <header className="mb-6 flex items-center justify-between gap-3 text-white">
        <Link href="/" className="font-black tracking-wide">XTRA-CASH</Link>
        <nav className="flex items-center gap-4 text-xs font-semibold sm:text-sm"><Link className="underline underline-offset-4" href="/terms">Terms</Link><Link className="underline underline-offset-4" href="/privacy">Privacy</Link><Link className="rounded-full bg-white/15 px-3 py-1.5" href="/app">App</Link></nav>
      </header>
      <section className="rounded-3xl border border-white/70 bg-white/95 p-5 shadow-2xl shadow-[#170829]/20 sm:p-9">
        <div className="mb-6 border-b border-[#ece4f4] pb-5"><p className="text-xs font-extrabold uppercase tracking-[.16em] text-[#8700bd]">XTRA-CASH · Policies</p><h1 className="mt-2 text-3xl font-black tracking-tight text-[#241034] sm:text-4xl">{title}</h1><p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">{intro}</p><p className="mt-3 text-xs text-slate-500">Version 1.0 · Updated {updated} · Review status: operational draft</p></div>
        <div className="space-y-6">{sections.map((section, index) => <section key={section.title} id={`section-${index + 1}`}><h2 className="text-base font-extrabold text-[#391153]">{section.title}</h2><div className="mt-2 space-y-2">{section.body.map((paragraph, p) => <p key={p} className="text-sm leading-6 text-slate-700">{paragraph}</p>)}</div></section>)}</div>
        <div className="mt-8 rounded-2xl bg-[#f5eefb] p-4 text-xs leading-5 text-slate-600">
          <p>These pages summarize current platform practices and are operational drafts for review by XTRA-CASH’s South African legal and compliance advisers before commercial use. Where a lender’s signed loan agreement gives the specific amount, rate, fees, repayment dates or security terms, that agreement governs the loan.</p>
          <p className="mt-2">For account or service questions, contact <a className="font-bold text-[#7800b2] underline" href="mailto:support@xtra-cash.com">support@xtra-cash.com</a>. For a formal complaint or dispute, contact <a className="font-bold text-[#7800b2] underline" href="mailto:complaints@xtra-cash.com">complaints@xtra-cash.com</a>. See the <Link className="font-bold text-[#7800b2] underline" href="/contact">contact directory</Link> for other public contact channels.</p>
        </div>
        <div className="mt-5 flex flex-wrap gap-3 text-sm font-bold text-[#7800b2]"><Link href="/terms" className="underline underline-offset-4">Terms &amp; Conditions</Link><Link href="/privacy" className="underline underline-offset-4">Privacy Policy</Link><Link href="/contact" className="underline underline-offset-4">Contact XTRA-CASH</Link><Link href="/app/profile" className="underline underline-offset-4">Manage your account</Link></div>
      </section>
    </div>
  </main>;
}
