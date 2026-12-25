'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';

const pwa = '/install';
const storeUrl = (value: string | undefined, host: string) => {
  if (!value) return null;
  try { const url = new URL(value); return url.protocol === 'https:' && url.hostname === host ? url.toString() : null; }
  catch { return null; }
};
const stores = {
  apple: storeUrl(process.env.NEXT_PUBLIC_XTRA_APPLE_STORE_URL, 'apps.apple.com'),
  android: storeUrl(process.env.NEXT_PUBLIC_XTRA_GOOGLE_PLAY_URL, 'play.google.com'),
  huawei: storeUrl(process.env.NEXT_PUBLIC_XTRA_HUAWEI_GALLERY_URL, 'appgallery.huawei.com'),
};

export default function GetAppPage() {
  const [destination, setDestination] = useState<string>(pwa);
  const [label, setLabel] = useState('XTRA-CASH web app');
  useEffect(() => {
    const agent = navigator.userAgent;
    const target = /iPhone|iPad|iPod/i.test(agent) ? stores.apple
      : /HUAWEI|HONOR/i.test(agent) ? stores.huawei
      : /Android/i.test(agent) ? stores.android : null;
    const name = /iPhone|iPad|iPod/i.test(agent) ? 'Apple App Store'
      : /HUAWEI|HONOR/i.test(agent) ? 'Huawei AppGallery'
      : /Android/i.test(agent) ? 'Google Play' : 'XTRA-CASH web app';
    if (target) { setDestination(target); setLabel(name); window.location.assign(target); }
    else { setDestination(pwa); setLabel('XTRA-CASH web app'); window.location.replace(pwa); }
  }, []);
  return <main className="mx-auto flex min-h-screen max-w-lg flex-col items-center justify-center gap-5 p-6 text-center">
    <Image src="/brand/logo-full.png" alt="XTRA-CASH" width={220} height={90} priority className="h-auto max-w-[220px]"/>
    <h1 className="text-2xl font-bold">Opening {label}</h1>
    <p className="text-sm text-muted">If your app store does not open, continue with the XTRA-CASH web app.</p>
    <a href={destination} className="rounded-xl bg-brand-purple px-5 py-3 font-bold text-white">Open {label}</a>
    <Link href={pwa} className="font-semibold text-brand-purple underline">Use the web app</Link>
  </main>;
}
