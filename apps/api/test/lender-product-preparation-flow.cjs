// Real HTTP requests against isolated in-memory PostgreSQL semantics.
// Only synthetic setup references and test balances; no live providers.
require('reflect-metadata');
const assert = require('node:assert/strict');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');
const { drizzle } = require('drizzle-orm/pglite');
const { sql, eq } = require('drizzle-orm');
const { Test } = require('@nestjs/testing');
const { ThrottlerStorage } = require('@nestjs/throttler');
const request = require('supertest');
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'isolated-product-preparation-jwt-secret';
process.env.IDENTITY_ENCRYPTION_KEY = 'isolated-product-preparation-identity-key';
process.env.ENABLE_DEMO_LOGIN = 'false';
process.env.ENABLE_SIMULATION = 'false';
process.env.DEMO_MODE = 'false';
const schema = require('../dist/db/schema');
const { AppModule } = require('../dist/app.module');
const { configureApp } = require('../dist/setup');
const { AuthService } = require('../dist/auth/auth.service');
const { MoneyConnector } = require('../dist/personal-loans/money-connector');
const { LenderProductPreparationService } = require('../dist/lender/product-preparation');

async function main() {
  const pg = new PGlite(), db = drizzle(pg, { schema });
  await require('./helpers/isolated-migrations.cjs').migrateIsolated(pg, path.join(__dirname, '../drizzle'));
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider('DB_BUNDLE').useValue({ db, pool: { end: () => pg.close() } })
    .overrideProvider(MoneyConnector).useValue({ call: async () => { throw Error('No bank calls permitted'); } })
    .overrideProvider(ThrottlerStorage).useValue({ increment: async () => ({ totalHits: 1, timeToExpire: 0, isBlocked: false, timeToBlockExpire: 0 }) })
    .compile();
  const app = module.createNestApplication({ rawBody: true, logger: false });
  configureApp(app);
  await app.init();
  const http = () => request(app.getHttpServer());
  const login = async user => ({ Authorization: 'Bearer ' + (await app.get(AuthService).issueTokens(user)).accessToken });
  try {
    const [agencyOwner, marketplaceOwner, admin, customer] = await db.insert(schema.users).values([
      { firstName: 'Synthetic', lastName: 'Agency', email: 'agency@product-test.invalid', roles: ['LENDER'], referralCode: 'PREPTEST1' },
      { firstName: 'Synthetic', lastName: 'Market', email: 'market@product-test.invalid', roles: ['LENDER'], referralCode: 'PREPTEST2' },
      { firstName: 'Synthetic', lastName: 'Admin', email: 'staff@product-test.invalid', roles: ['ADMIN'], referralCode: 'PREPTEST3' },
      { firstName: 'Synthetic', lastName: 'Customer', email: 'customer@product-test.invalid', roles: ['CONSUMER'], referralCode: 'PREPTEST4' },
    ]).returning();
    const [agency, marketplace] = await db.insert(schema.lenderOrgs).values([
      { ownerUserId: agencyOwner.id, name: 'Synthetic Agency', contactEmail: 'agency@product-test.invalid', contactPhone: 'LOCAL-ONLY', agencyOnboarding: true, ncrNumber: 'NCRCP-SYNTHETIC' },
      { ownerUserId: marketplaceOwner.id, name: 'Synthetic Marketplace', contactEmail: 'market@product-test.invalid', contactPhone: 'LOCAL-ONLY', accreditationStatus: 'ACCREDITED', ncrNumber: 'NCRCP-SYNTHETIC-2' },
    ]).returning();
    await db.execute(sql`UPDATE lender_orgs SET fee_commitment_required=true WHERE id=${marketplace.id}`);
    const agencyAuth = await login(agencyOwner), marketAuth = await login(marketplaceOwner), adminAuth = await login(admin), customerAuth = await login(customer);
    const route = '/lender/product-preparations';
    const office = `/admin/lenders/${agency.id}/product-preparations`;
    const initial = (await http().get(route).set(agencyAuth).expect(200)).body;
    assert.deepEqual(initial.map(r => [r.product,r.version,r.status]), [['PERSONAL',0,'PREPARATION_ONLY'],['BNPL',0,'PREPARATION_ONLY']]);
    const before = async () => {
      const values = await db.execute(sql`SELECT
        (SELECT count(*)::int FROM loan_offers) AS offers,
        (SELECT count(*)::int FROM application_candidate_offers) AS candidates,
        (SELECT count(*)::int FROM personal_loan_applications) AS applications,
        (SELECT count(*)::int FROM lender_funding) AS funding,
        (SELECT count(*)::int FROM lender_fee_commitments) AS fees,
        (SELECT count(*)::int FROM lender_capacity) AS capacity,
        (SELECT count(*)::int FROM activity_notifications) AS notifications,
        (SELECT count(*)::int FROM personal_agreements) AS agreements,
        (SELECT count(*)::int FROM loans) AS loans`);
      return values.rows[0];
    };
    const baseline = await before();
    const personal = { version: 0, proposedModel: 'PROVIDER_LED', proposedFeeBasis: 'NO_UPFRONT_PROPOSED', proposedFeeCents: null, plannedCapacityCents: 500000 };
    const bnpl = { version: 0, proposedModel: 'CREDIT_MALL', proposedFeeBasis: 'FIXED_UPFRONT_PROPOSED', proposedFeeCents: 12300, plannedCapacityCents: 100000 };
    await http().put(route + '/PERSONAL').set(agencyAuth).send(personal).expect(200);
    await http().put(office + '/BNPL').set(adminAuth).send(bnpl).expect(200);
    const saved = (await http().get(route).set(agencyAuth).expect(200)).body;
    assert.equal(saved[0].proposedModel, personal.proposedModel);
    assert.equal(saved[0].plannedCapacityCents, 500000);
    assert.equal(saved[1].proposedFeeCents, 12300);
    assert.equal(saved[1].plannedCapacityCents, 100000);
    assert.equal(saved[0].version, 1); assert.equal(saved[1].version, 1);
    assert.ok(saved.every(r => r.status === 'PREPARATION_ONLY'));
    await http().put(route + '/PERSONAL').set(agencyAuth).send(personal).expect(409);
    await http().put(route + '/PERSONAL').set(agencyAuth).send({ ...personal, version: 1, active: true }).expect(400);
    await http().put(office + '/PERSONAL').set(adminAuth).send({ ...personal, version: 1, paidAt: '2027-01-02' }).expect(400);
    await http().put(route + '/PERSONAL').set(agencyAuth).send({ ...personal, version: 1, proposedFeeCents: 10500 }).expect(400);
    await http().put(route + '/OTHER').set(agencyAuth).send(personal).expect(400);
    await http().get(office).set(marketAuth).expect(403);
    await http().get(route).set(customerAuth).expect(403);
    assert.ok((await http().get(route).set(marketAuth).expect(200)).body.every(r => r.version === 0));
    const service = app.get(LenderProductPreparationService);
    await assert.rejects(() => service.save({ id: agencyOwner.id, roles: ['LENDER'], supportSessionId: 'synthetic' }, 'PERSONAL', { ...personal, version: 1 }), /Support sessions/);
    await http().put(route + '/PERSONAL').set(agencyAuth).send({ ...personal, version: 1, plannedCapacityCents: 700000 }).expect(200);
    const after = (await http().get(route).set(agencyAuth).expect(200)).body;
    assert.equal(after[0].version, 2); assert.equal(after[0].plannedCapacityCents, 700000);
    assert.deepEqual(after[1],saved[1]);
    // Existing marketplace activation gates must not treat proposed fees/capacity as paid/funded.
    await http().put(route + '/PERSONAL').set(marketAuth).send({ ...personal, proposedModel: 'CREDIT_MALL' }).expect(200);
    await db.insert(schema.platformSettings).values({key:'launch.lenderOffers',value:'LIVE'}).onConflictDoUpdate({target:schema.platformSettings.key,set:{value:'LIVE'}});
    const offer = { productType:'PERSONAL', name:'Synthetic personal', active:true, termMonths:1, monthlyInterestRateBps:0,
      initiationFeeCents:0,monthlyServiceFeeCents:0,minAmountCents:50000,maxAmountPerUserCents:100000,
      minMonthlyIncomeCents:0,minCreditScore:0,minAge:18,maxAge:100,employmentStatuses:[],provinces:[] };
    const denied = await http().post('/lender/offers').set(marketAuth).send(offer).expect(409);
    assert.equal(denied.body.code,'FEE_PENDING');
    const agencyDenied = await http().post('/lender/offers').set(agencyAuth).send(offer).expect(409);
    assert.equal(agencyDenied.body.code,'LENDER_NOT_ACCREDITED');
    await db.update(schema.platformSettings).set({value:'OFF'}).where(eq(schema.platformSettings.key,'launch.lenderOffers'));
    await http().post('/lender/offers').set(marketAuth).send(offer).expect(503);
    assert.deepEqual(await before(),baseline);
    const [unchanged] = await db.select().from(schema.lenderOrgs).where(eq(schema.lenderOrgs.id, agency.id));
    assert.equal(unchanged.accreditationStatus,agency.accreditationStatus);
    assert.equal(unchanged.agencyOnboarding,true);
    assert.equal(unchanged.availableCents,agency.availableCents);
    console.log('PASS: independent product preparations, owner/office permissions, stale and forbidden writes, marketplace prerequisites and disabled release remain intact; no offer, notification, fee, funding or agreement created.');
  } finally { await app.close(); }
}
main().catch(err => { console.error(err); process.exitCode = 1; });
