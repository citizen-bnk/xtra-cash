// Isolated HTTP + PostgreSQL semantics. All records, balances and receipts below
// are synthetic; the application never connects to a real database or bank.
require('reflect-metadata');
const assert = require('node:assert/strict');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');
const { drizzle } = require('drizzle-orm/pglite');
const { eq, sql } = require('drizzle-orm');
const { Test } = require('@nestjs/testing');
const { ThrottlerStorage } = require('@nestjs/throttler');
const request = require('supertest');
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'isolated-manual-offer-test-secret-32';
process.env.IDENTITY_ENCRYPTION_KEY = 'isolated-manual-offer-encryption-key';
process.env.ENABLE_DEMO_LOGIN = 'false';
process.env.ENABLE_SIMULATION = 'false';
process.env.DEMO_MODE = 'false';
const schema = require('../dist/db/schema');
const { AppModule } = require('../dist/app.module');
const { configureApp } = require('../dist/setup');
const { AuthService } = require('../dist/auth/auth.service');
const { MoneyConnector } = require('../dist/personal-loans/money-connector');
const { applicationCandidateOffers } = require('../dist/personal-loans/lender-ai.schema');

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
  const login = async (user) => ({ Authorization: 'Bearer ' + (await app.get(AuthService).issueTokens(user)).accessToken });
  try {
    const [borrower, lender, admin] = await db.insert(schema.users).values([
      { firstName: 'Test', lastName: 'Borrower', email: 'borrower@manual-offer.invalid', roles: ['CONSUMER'], referralCode: 'MANUALTEST1' },
      { firstName: 'Test', lastName: 'Lender', email: 'lender@manual-offer.invalid', roles: ['LENDER'], referralCode: 'MANUALTEST2' },
      { firstName: 'Test', lastName: 'Reviewer', email: 'reviewer@manual-offer.invalid', roles: ['ADMIN'], referralCode: 'MANUALTEST3' },
    ]).returning();
    const [org] = await db.insert(schema.lenderOrgs).values({
      ownerUserId: lender.id, name: 'Isolated Lender', contactEmail: 'lender@manual-offer.invalid',
      contactPhone: 'LOCAL-ONLY', accreditationStatus: 'ACCREDITED', ncrNumber: 'NCRCP-ISOLATED',
    }).returning();
    await db.execute(sql`UPDATE lender_orgs SET fee_commitment_required=true WHERE id=${org.id}`);
    const [application] = await db.insert(schema.personalLoanApplications).values({
      userId: borrower.id, lenderId: org.id, amountCents: 100000, termMonths: 1, repaymentDays: 30,
      purpose: 'Synthetic test', monthlyIncomeCents: 2000000, monthlyExpensesCents: 500000,
      status: 'UNDER_REVIEW', consentAt: new Date(), idempotencyKey: 'manual-offer-test-001',
    }).returning();
    const route = '/loan-operations/applications/' + application.id + '/offer';
    const payload = { amountCents: 100000, termMonths: 1, monthlyInterestRateBps: 100, initiationFeeCents: 0, monthlyServiceFeeCents: 0 };
    const lenderAuth = await login(lender), adminAuth = await login(admin);
    const commitmentRoute = '/admin/lenders/' + org.id + '/fee-commitment';
    const countOffers = async () => (await db.select().from(schema.loanOffers).where(eq(schema.loanOffers.applicationId, application.id))).length;
    const countCandidates = async () => (await db.select().from(applicationCandidateOffers).where(eq(applicationCandidateOffers.applicationId, application.id))).length;
    const unpaid = await http().post(route).set(lenderAuth).send(payload).expect(400);
    assert.match(unpaid.body.message, /platform fee commitment/);
    const forecast = await http().put(commitmentRoute).set(adminAuth)
      .send({ projectedFeesCents: 350000, agreementReference: 'SYNTHETIC-001', forecastBasis: 'Synthetic agreement for isolated testing' }).expect(200);
    assert.equal(forecast.body.commitmentCents, 10500);
    await http().post(commitmentRoute + '/payment').set(adminAuth)
      .send({ paymentReference: 'SYNTHETIC-RECEIPT-001', amountCents: 10500 }).expect(201);
    const personalOffer = await http().post('/lender/offers').set(lenderAuth).send({
      productType: 'PERSONAL', name: 'Synthetic personal offer', active: true, termMonths: 1,
      monthlyInterestRateBps: 100, initiationFeeCents: 0, monthlyServiceFeeCents: 0,
      minAmountCents: 50000, maxAmountPerUserCents: 100000, minMonthlyIncomeCents: 0,
      minCreditScore: 0, minAge: 18, maxAge: 100, employmentStatuses: [], provinces: [],
    }).expect(201);
    assert.equal(personalOffer.body.active, true);
    assert.equal(personalOffer.body.productType, 'PERSONAL');
    await http().post(route).set(lenderAuth).send(payload).expect(201);
    assert.equal(await countOffers(), 1);
    assert.equal(await countCandidates(), 1);
    const [unchanged] = await db.select().from(schema.personalLoanApplications).where(eq(schema.personalLoanApplications.id, application.id));
    assert.equal(unchanged.status, 'OFFERS_AVAILABLE');
    // A positive control, with capacity supplied only within the synthetic database.
    await db.execute(sql`INSERT INTO lender_capacity(lender_id,bnpl_limit,personal_limit,guarantee_limit,bnpl_customer_limit) VALUES(${org.id},100000,100000,0,50000) ON CONFLICT(lender_id) DO UPDATE SET bnpl_limit=100000,personal_limit=100000,bnpl_customer_limit=50000`);
    await db.insert(schema.loanOffers).values({
      lenderId: org.id, name: 'Synthetic Welcome', productType: 'BNPL', welcomeOnly: true, active: true,
      monthlyInterestRateBps: 0, termMonths: 1, minAmountCents: 50000, maxAmountPerUserCents: 50000,
    });
    await http().post(route).set(lenderAuth).send(payload).expect(201);
    assert.equal(await countOffers(), 2);
    assert.equal(await countCandidates(), 2);
    console.log('PASS: unpaid fee commitment remains blocked; paid lender can activate personal offers and send application offers without a separate Welcome BNPL offer; funded Welcome BNPL remains independently supported.');
  } finally { await app.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
