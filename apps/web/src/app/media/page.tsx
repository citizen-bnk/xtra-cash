import Image from 'next/image';
import Link from 'next/link';
import { ArrowDownToLine, ArrowUpRight, Image as ImageIcon, Palette, Store, Video } from 'lucide-react';

const libraries = [
  {
    title: 'Brand assets',
    description: 'Logo variations, campaign artwork, product images and identity materials.',
    href: 'https://citizenpayenterprise-my.sharepoint.com/:f:/g/personal/pule_citizenpay_co_za/IgA4E-5-o2jmTYHIBR0d-NBcAdM1ik61-kHdQqGa2_v8EVA',
    icon: Palette,
  },
  {
    title: 'People & product imagery',
    description: 'Website-ready photos and visuals for XTRA-CASH products and services.',
    href: 'https://citizenpayenterprise-my.sharepoint.com/:f:/g/personal/pule_citizenpay_co_za/IgDtaK88tyQiTLl9_aWmLM_yAQmRl9JkduLRE6a233W0GT8',
    icon: ImageIcon,
  },
  {
    title: 'Social media',
    description: 'Approved campaign graphics for social channels.',
    href: 'https://citizenpayenterprise-my.sharepoint.com/:f:/g/personal/pule_citizenpay_co_za/IgC_UojUDUnjRoi7L4sjY5-DATXNosB1VUm1wdviU_WjAz0',
    icon: ArrowUpRight,
  },
  {
    title: 'Videos & campaigns',
    description: 'Brand videos, launch material and campaign media.',
    href: 'https://citizenpayenterprise-my.sharepoint.com/:f:/g/personal/pule_citizenpay_co_za/IgC2OJNAjtbGSJVa2ROnFmbVAfe58w8T5iCV4E1RV6XYeLY',
    icon: Video,
  },
];

export const metadata = {
  title: 'Media & brand resources | XTRA-CASH',
  description: 'Download official XTRA-CASH logos and access approved brand and campaign media.',
};

export default function MediaPage() {
  return <main className="min-h-screen bg-[#f8f4fc] text-[#1b1030]">
    <header className="bg-gradient-to-r from-[#5c2394] via-[#a617d3] to-[#d91f63] text-white">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-5 sm:px-8">
        <Link href="/" aria-label="XTRA-CASH home"><Image src="/brand/lockup-white.png" alt="XTRA-CASH — Put out the fire" width={250} height={88} priority className="h-auto w-44 sm:w-56" /></Link>
        <Link href="/" className="rounded-full border border-white/40 px-4 py-2 text-sm font-semibold hover:bg-white/10">Home</Link>
      </div>
    </header>
    <section className="mx-auto max-w-6xl px-5 py-10 sm:px-8 sm:py-14">
      <div className="max-w-2xl">
        <p className="text-xs font-bold uppercase tracking-[.18em] text-[#7b35ae]">Media centre</p>
        <h1 className="mt-2 text-3xl font-black sm:text-5xl">XTRA-CASH brand resources</h1>
        <p className="mt-3 text-base text-[#5e5369] sm:text-lg">Download the official logos or browse approved campaign and product media.</p>
      </div>
      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <section className="rounded-3xl border border-[#eadcf4] bg-white p-5 shadow-sm sm:col-span-2 lg:col-span-1">
          <div className="grid h-11 w-11 place-items-center rounded-2xl bg-[#f4e7ff] text-[#711db0]"><ArrowDownToLine className="h-5 w-5" /></div>
          <h2 className="mt-4 text-lg font-extrabold">Official logos</h2>
          <p className="mt-1 text-sm text-[#665b70]">Use the supplied logo files without altering their colours or proportions.</p>
          <div className="mt-4 grid gap-2">
            <a download href="/brand/lockup.png" className="flex min-h-11 items-center justify-between rounded-xl bg-[#f8f4fc] px-3 text-sm font-bold text-[#54217f] hover:bg-[#efe2fb]">Full logo, colour <ArrowDownToLine className="h-4 w-4" /></a>
            <a download href="/brand/lockup-white.png" className="flex min-h-11 items-center justify-between rounded-xl bg-[#f8f4fc] px-3 text-sm font-bold text-[#54217f] hover:bg-[#efe2fb]">Full logo, white <ArrowDownToLine className="h-4 w-4" /></a>
            <a download href="/brand/mark.png" className="flex min-h-11 items-center justify-between rounded-xl bg-[#f8f4fc] px-3 text-sm font-bold text-[#54217f] hover:bg-[#efe2fb]">Flaming wallet mark <ArrowDownToLine className="h-4 w-4" /></a>
          </div>
        </section>
        {libraries.map(({ title, description, href, icon: Icon }) => <a key={title} href={href} target="_blank" rel="noreferrer" className="group rounded-3xl border border-[#eadcf4] bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
          <div className="grid h-11 w-11 place-items-center rounded-2xl bg-[#f4e7ff] text-[#711db0]"><Icon className="h-5 w-5" /></div>
          <h2 className="mt-4 flex items-center gap-2 text-lg font-extrabold">{title}<ArrowUpRight className="h-4 w-4 text-[#9a6bc0] transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5" /></h2>
          <p className="mt-1 text-sm text-[#665b70]">{description}</p>
          <span className="mt-4 inline-block text-sm font-bold text-[#6b20a3]">Open shared folder</span>
        </a>)}
      </div>
      <aside className="mt-6 rounded-2xl border border-[#f5c782] bg-[#fff8e9] p-4 sm:p-5">
        <div className="flex items-start gap-3"><Store className="mt-0.5 h-5 w-5 shrink-0 text-[#bb6510]" /><div><h2 className="font-extrabold">Restaurant QR & window signage</h2><p className="mt-1 text-sm text-[#665b70]">Restaurant QR codes are venue-specific. Ask XTRA-CASH for the active code and approved print artwork for that venue before producing signage; a general media QR could send customers to the wrong restaurant.</p></div></div>
      </aside>
      <p className="mt-6 text-xs text-[#756a80]">Shared folders open in Microsoft OneDrive. Download and use media in line with XTRA-CASH brand and partner permissions.</p>
    </section>
  </main>;
}
