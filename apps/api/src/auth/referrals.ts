import { BadRequestException } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import type { DbOrTx } from '../db/client';
import { users } from '../db/schema';

export async function resolveReferrer(db: DbOrTx, code?: string): Promise<string | null> {
  if (!code) return null;
  const referrer = await db.query.users.findFirst({
    columns: { id: true },
    where: eq(users.referralCode, code.trim().toUpperCase()),
  });
  if (!referrer) throw new BadRequestException('Referral code not found');
  return referrer.id;
}
