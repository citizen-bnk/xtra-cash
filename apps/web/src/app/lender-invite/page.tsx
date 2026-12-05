import type { Metadata } from 'next';
import Registration from './Registration';

export const metadata: Metadata = { title:'Lender invitation | XTRA-CASH', robots:{ index:false, follow:false }, referrer:'no-referrer' };

export default function LenderInvitation() { return <Registration />; }
