import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { decryptIdentity } from '../auth/identity-crypto';
import { BillerIntakeService } from './biller-intake.service';

describe('biller intake', () => {
  let db: PGlite;
  let service: BillerIntakeService;
  const user = { id: 'test-customer', email: 'customer@example.test', roles: ['CONSUMER'] } as never;
  const audit = { log: jest.fn() };
  beforeAll(async () => {
    process.env.IDENTITY_ENCRYPTION_KEY = 'test-only-encryption-key-32-characters-minimum';
    db = new PGlite();
    await db.exec('CREATE TABLE users(id text PRIMARY KEY); INSERT INTO users VALUES (\'test-customer\');');
    const migration = readFileSync(path.join(__dirname, '../../drizzle/0088_biller_intake.sql'), 'utf8');
    for (const statement of migration.split('--> statement-breakpoint')) await db.exec(statement);
    service = new BillerIntakeService({ query: (query: string, values?: unknown[]) => db.query(query, values) } as never, audit as never);
    jest.spyOn(service, 'search').mockResolvedValue({ status: 'COMPLETE', results: [{ title: 'Example Utilities', url: 'https://example.test/', description: 'Official website', contactEmail: null, contactPhone: null }] });
  });
  afterAll(async () => { await db.close(); delete process.env.IDENTITY_ENCRYPTION_KEY; });

  it('records an encrypted customer reference and an outreach lead without creating a payment', async () => {
    const result = await service.request(user, { name: 'Example Utilities', accountReference: 'INV-123456', estimatedAmountCents: 12000, selectedWebsite: 'https://example.test/' });
    expect(result.status).toBe('AWAITING_BILLER');
    expect(result.paymentAvailable).toBe(false);
    const saved = await db.query<{ account_reference_encrypted: string; account_reference_masked: string }>('SELECT account_reference_encrypted,account_reference_masked FROM utility_biller_requests');
    expect(saved.rows[0].account_reference_encrypted).not.toContain('INV-123456');
    expect(decryptIdentity(saved.rows[0].account_reference_encrypted)).toBe('INV-123456');
    expect(saved.rows[0].account_reference_masked).toContain('••••');
    const leads = await service.leads();
    expect(leads).toHaveLength(1);
    expect(leads[0].request_count).toBe(1);
    await expect(service.request(user, { name: 'Example Utilities', accountReference: 'INV-123456' })).rejects.toThrow('already submitted');
  });
});
