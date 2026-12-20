import { notFound } from 'next/navigation';
import { MotionPreview } from './MotionPreview';

export const metadata = { title: 'XTRA Motion Preview', robots: { index: false, follow: false } };

export default function PreviewPage() {
  if (process.env.NEXT_PUBLIC_UAT_FIRE_ICE_BRAND !== '1') notFound();
  return <MotionPreview />;
}
