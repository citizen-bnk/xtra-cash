import type { Metadata } from 'next';
import Link from 'next/link';
import { Logo } from '@xtra/ui';
import { fireFilesTag } from '@xtra/shared';
import { FireFilesVisit } from './visit';

export const metadata: Metadata = {
 title:'Fire Files · XTRA-CASH',
 description:'Explore XTRA-CASH financial education and customer support.',
 robots:{index:false,follow:true},
 alternates:{canonical:'https://xtra-cash.com/fire-files'},
};
export default async function FireFilesPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
 const q=await searchParams;
 const tag=fireFilesTag(q.utm_source,q.utm_medium,q.utm_campaign,q.utm_content);
 return <main className="mx-auto min-h-screen max-w-4xl px-4 py-10 sm:px-6">
  <Link href="/" aria-label="XTRA-CASH home"><Logo/></Link>
  {tag&&<FireFilesVisit channel={tag.channel} episode={tag.episode}/>}
  <section className="mt-8 rounded-3xl bg-gradient-to-br from-[#32144e] via-[#5c2394] to-[#a617d3] p-8 text-white sm:p-12">
   <p className="text-sm font-bold uppercase tracking-widest">Put out the fire</p>
   <h1 className="mt-3 font-display text-4xl font-bold">The Fire Files</h1>
   <p className="mt-4 max-w-xl text-lg">Real-world money challenges. Practical financial education. Explore XTRA-CASH and learn how to contact our team.</p>
   <p className="mt-4 text-sm text-white/80">XTRA-CASH is a fintech software platform. Credit is subject to independent registered lenders' assessments and applicable approvals. No credit is guaranteed.</p>
   <div className="mt-6 flex flex-wrap gap-3">
    <Link className="rounded-full bg-white px-5 py-3 font-bold text-[#32144e]" href="/">Explore XTRA-CASH</Link>
    <Link className="rounded-full border border-white px-5 py-3 font-bold" href="/contact">Contact the team</Link>
   </div>
  </section>
  <p className="mt-5 text-sm text-muted">Tagged campaign links contribute aggregate landing counts. No account identity or customer details are used for this campaign measurement.</p>
 </main>;
}
