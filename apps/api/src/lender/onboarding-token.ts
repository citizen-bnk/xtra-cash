import { createHmac, timingSafeEqual } from 'node:crypto';

export const lenderInviteId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export const lenderPortalPath = '/lender/accreditation';

export function lenderInviteToken(id: string) {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32 || !lenderInviteId.test(id)) throw new Error('Lender invitation signing is unavailable');
  return id + '.' + createHmac('sha256', secret).update('lender-onboarding-v1:' + id).digest('base64url');
}

export function readLenderInvite(token: string) {
  const [id, signature] = token.split('.');
  if (!lenderInviteId.test(id) || !/^[\w-]{43}$/.test(signature ?? '') || token.length !== 80) return null;
  return timingSafeEqual(Buffer.from(token), Buffer.from(lenderInviteToken(id))) ? id : null;
}
