// Same-origin: /api/* is proxied to the API server-side (src/app/api/[...path]/route.ts).
export const API_URL = '/api';
export const ADMIN_URL = (process.env.NEXT_PUBLIC_ADMIN_URL ?? 'https://admin.xtra-cash.com').replace(/\/$/, '');
export const WEB_URL = (process.env.NEXT_PUBLIC_WEB_URL ?? 'https://xtra-cash.com').replace(/\/$/, '');
export const API_ORIGIN = (process.env.NEXT_PUBLIC_API_ORIGIN ?? 'https://api.xtra-cash.com').replace(/\/$/, '');
export const XTRA_API_URL = (process.env.NEXT_PUBLIC_XTRA_API_URL ?? 'https://operations-api.xtra-cash.com').replace(/\/$/, '');

import type { Me } from '@xtra/shared';
/** Where a user lands after signing in. */
export function homeFor(me: Pick<Me, 'roles'>): string {
  if (me.roles.includes('CONSUMER') || me.roles.includes('ADMIN') || me.roles.includes('SUPER_ADMIN')) return '/app';
  if (me.roles.includes('LENDER')) return '/lender';
  if (me.roles.includes('AFFILIATE')) return '/affiliate';
  if (me.roles.includes('SALES_REP')) return '/team';
  return '/app';
}
