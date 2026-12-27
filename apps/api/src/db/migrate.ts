import 'dotenv/config';
import path from 'path';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { createDb } from './client';

async function main() {
  const { db, pool } = createDb();
  await migrate(db, { migrationsFolder: path.join(__dirname, '../../drizzle') });
  const moyaSchema = await pool.query<{ ready: boolean }>(`SELECT
    EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='chat_conversations' AND column_name='human_takeover_at')
    AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='chat_channel_status' AND column_name='last_reply_failure_at')
    AND to_regclass('public.moya_health_checks') IS NOT NULL
    AND to_regclass('public.moya_application_update_attempts') IS NOT NULL AS ready`);
  if (!moyaSchema.rows[0]?.ready) throw new Error('Moya schema is incomplete after migrations.');
  if (process.env.VERCEL_ENV === 'production') {
    const { rows } = await pool.query<{ count: number }>(
      "SELECT count(*)::int AS count FROM audit_logs WHERE action = 'lender.capacity_initialized'",
    );
    console.log(`Lenders initialised from reconciled funds: ${rows[0].count}`);
    const welcome = await pool.query<{ count: number }>(
      "SELECT count(*)::int AS count FROM loan_offers WHERE welcome_only AND active",
    );
    console.log(`Active Welcome BNPL offers: ${welcome.rows[0].count}`);
  }
  await pool.end();
  console.log('Migrations applied');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
