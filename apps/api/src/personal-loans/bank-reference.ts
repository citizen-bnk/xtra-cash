import { sql } from 'drizzle-orm';
import type { DbOrTx } from '../db/client';
export async function lockBankReference(tx:DbOrTx, reference:string){
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${'bank-transaction:'+reference.toUpperCase()},0))`);
}
