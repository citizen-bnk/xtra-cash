import { randomBytes } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import type { Role } from '@xtra/shared';
import { createDb } from './client';
import { auditLogs, refreshTokens, users } from './schema';

async function main() {
  if (process.env.VERCEL_ENV !== 'production' || process.env.VERCEL_PROJECT_NAME !== 'xtra-cash-uat-api' ||
      process.env.XTRA_ENVIRONMENT !== 'uat') return;

  const assignments: { email: string; roles: Role[]; label: string }[] = [
    { email: process.env.UAT_SUPER_ADMIN_EMAIL?.trim().toLowerCase() ?? '', roles: ['ADMIN', 'SUPER_ADMIN'], label: 'Super Admin' },
    { email: process.env.UAT_ADMIN_EMAIL?.trim().toLowerCase() ?? '', roles: ['ADMIN'], label: 'Admin' },
  ];
  if (assignments.every(item => !item.email)) return;
  if (assignments.some(item => !/^\S+@\S+\.\S+$/.test(item.email)) || assignments[0].email === assignments[1].email) {
    throw new Error('Set two different UAT staff email addresses.');
  }

  const { db, pool } = createDb();
  try {
    const states = await db.transaction(async tx => {
      const results = [];
      for (const item of assignments) {
        const matches = await tx.select().from(users).where(sql`lower(${users.email}) = ${item.email}`).for('update');
        if (matches.length > 1) throw new Error('An ambiguous UAT staff email must be reconciled.');
        const [account] = matches;
        if (account?.status === 'SUSPENDED') {
          results.push({ requested: item.label, state: 'suspended', roles: account.roles });
          continue;
        }
        if (!account) {
          const [created] = await tx.insert(users).values({
            email: item.email, firstName: 'UAT', lastName: item.label, roles: item.roles,
            referralCode: 'XCUAT' + randomBytes(10).toString('hex').toUpperCase(),
          }).returning({ id: users.id });
          await tx.insert(auditLogs).values({ action: 'uat.staff_created', entityType: 'user', entityId: created.id, meta: { roles: item.roles } });
          results.push({ requested: item.label, state: 'created; password setup required', roles: item.roles });
          continue;
        }
        const roles = [...new Set([...account.roles, ...item.roles])];
        if (roles.length !== account.roles.length) {
          await tx.update(users).set({ roles }).where(eq(users.id, account.id));
          await tx.update(refreshTokens).set({ revokedAt: new Date(), replacementEncrypted: null })
            .where(eq(refreshTokens.userId, account.id));
          await tx.insert(auditLogs).values({ action: 'uat.staff_roles_changed', entityType: 'user', entityId: account.id, meta: { roles } });
        }
        results.push({ requested: item.label, state: roles.length === account.roles.length ? 'confirmed' : 'updated', roles, hasPassword: !!account.passwordHash });
      }
      return results;
    });
    console.log('UAT staff access verified', JSON.stringify(states));
  } finally {
    await pool.end();
  }
}

main().catch(error => {
  console.error('UAT staff access was not configured:', error instanceof Error ? error.name : 'unknown error');
  process.exitCode = 1;
});
