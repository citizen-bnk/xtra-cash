const assert = require('node:assert/strict');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');
const { drizzle } = require('drizzle-orm/pglite');
const { readMigrationFiles } = require('drizzle-orm/migrator');
const { and, eq } = require('drizzle-orm');
const { Test } = require('@nestjs/testing');
const request = require('supertest');
const bcrypt = require('bcryptjs');
require('reflect-metadata');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'isolated-recovery-tests-key-at-least-32';
process.env.IDENTITY_ENCRYPTION_KEY = 'isolated-recovery-encryption-at-least-32';
const schema = require('../dist/db/schema');
const { AppModule } = require('../dist/app.module');
const { AuthService } = require('../dist/auth/auth.service');
const { PasswordResetService } = require('../dist/auth/password-reset');
const { encryptIdentity, secretHash } = require('../dist/auth/identity-crypto');
const { affiliateInviteLink } = require('@xtra/shared');
const { configureApp } = require('../dist/setup');

async function verifyWalletFunding(http, app, db) {
  process.env.WALLET_DEPOSIT_BANK_DETAILS = 'Isolated bank account for tests';
  const [customer] = await db.insert(schema.users).values({
    firstName: 'Wallet', lastName: 'Fixture', roles: ['CONSUMER'], referralCode: 'WALLET-TERMS-HTTP',
  }).returning();
  const session = await app.get(AuthService).issueTokens(customer);
  const authorize = test => test.set('Authorization', 'Bearer ' + session.accessToken);
  const url = '/me/wallet/deposits';
  const wallet = await authorize(http().get(url)).expect(200);
  assert.ok(wallet.body.fundingTerms.version);
  const input = { amountCents: 5000, clientKey: 'wallet-terms-fixture' };
  const missing = await authorize(http().post(url)).send(input).expect(400);
  assert.match(missing.body.message, /accept the current wallet funding terms/);
  await authorize(http().post(url)).send({ ...input, termsAccepted: true, termsVersion: 'stale' }).expect(400);
  const consent = { ...input, termsAccepted: true, termsVersion: wallet.body.fundingTerms.version };
  const deposit = await authorize(http().post(url)).send(consent).expect(201);
  assert.ok(deposit.body.id);
  const retry = await authorize(http().post(url)).send(consent).expect(201);
  assert.equal(retry.body.id, deposit.body.id);
  const audit = await db.select().from(schema.auditLogs).where(and(
    eq(schema.auditLogs.actorId, customer.id), eq(schema.auditLogs.entityId, 'wallet-funding-terms'),
  ));
  assert.equal(audit.length, 1);
  assert.equal(audit[0].meta.version, consent.termsVersion);
}

async function verifyCompletedIdentity(app, db, account) {
  const { CreditService } = require('../dist/consumer/credit.service');
  const credit = app.get(CreditService);
  const initial = await credit.context(account.id);
  assert.match(initial.reasonIfNone, /Add your identity and affordability details/);
  await db.insert(schema.personalVerifications).values({
    userId: account.id, identityType: 'ID', identityNumber: 'synthetic-fixture',
    mobile: '0800000000', address: 'Synthetic fixture address',
    identityFileKey: 'identity-fixture', addressFileKey: 'address-fixture',
    status: 'VERIFIED', consentAt: new Date(),
  });
  const verified = await credit.context(account.id);
  assert.match(verified.reasonIfNone, /Your identity is verified. Add your monthly income and expenses/);
  assert.equal(verified.profile, null);
}

async function verifySixDigitReset(http, app, db, messages) {
  const email = 'otp-fixture@example.invalid';
  const updatedPassword = 'Six digit fixture updated password 123';
  const [account] = await db.insert(schema.users).values({
    firstName: 'OTP', lastName: 'Fixture', email, roles: ['CONSUMER'], referralCode: 'RESET-SIX',
  }).returning();
  const requestCode = async () => {
    await http().post('/auth/password-reset/request').send({ email, format: 'six-digit' }).expect(200);
    const sent = messages.at(-1);
    assert.deepEqual(sent.to, [email]);
    const code = sent.text.match(/^\d{6}$/m)?.[0];
    assert.ok(code, 'The email must contain exactly six digits');
    return code;
  };
  const service = app.get(PasswordResetService);
  const code = await requestCode();
  await http().post('/auth/password-reset/finish').send({
    code, email: 'unrelated@example.invalid', password: updatedPassword,
  }).expect(400);
  await http().post('/auth/password-reset/finish').send({ code, email, password: updatedPassword }).expect(200);
  await http().post('/auth/password-reset/finish').send({ code, email, password: updatedPassword }).expect(400);
  const login = await http().post('/auth/login').send({ identifier: email, password: updatedPassword }).expect(200);
  assert.equal(login.body.user.id, account.id);

  await db.update(schema.authChallenges).set({ createdAt: new Date(Date.now() - 61_000) })
    .where(eq(schema.authChallenges.provider, 'password_reset_otp'));
  const next = await requestCode();
  const wrong = next === '000000' ? '000001' : '000000';
  for (let attempt = 0; attempt < 5; attempt++) {
    await assert.rejects(service.finish(wrong, updatedPassword, email), /invalid or expired/);
  }
  await assert.rejects(service.finish(next, updatedPassword, email), /invalid or expired/);
  const challenges = await db.select().from(schema.authChallenges).where(eq(schema.authChallenges.provider, 'password_reset_otp'));
  assert.equal(challenges.find(challenge => challenge.attempts === 5)?.consumedAt instanceof Date, true);
}

async function verifyAffiliateSignup(http, db) {
  const [affiliate] = await db.insert(schema.users).values({
    firstName: 'Referral', lastName: 'Fixture', roles: ['AFFILIATE'], referralCode: 'XCINVITE-TEST',
  }).returning();
  const link = new URL(affiliateInviteLink('https://uat.example.invalid/', affiliate.referralCode.toLowerCase()));
  assert.equal(link.pathname, '/register');
  assert.equal(link.searchParams.get('type'), 'CONSUMER');
  const referralCode = link.searchParams.get('ref');
  const standard = await http().post('/auth/quick-register').send({
    identifier: 'referred-password@example.invalid', password: 'Affiliate fixture password 123',
    consent: true, accountType: 'CONSUMER', referralCode,
  }).expect(201);
  const signupToken = 'isolated-google-signup-token-0123456789';
  await db.insert(schema.authChallenges).values({
    provider: 'google_signup', secretHash: secretHash(signupToken), bindingHash: secretHash(signupToken),
    payload: encryptIdentity(JSON.stringify({ subject: 'isolated-referral-google', email: 'referred-google@example.invalid' })),
    expiresAt: new Date(Date.now() + 60_000),
  });
  const google = await http().post('/auth/passwordless/google/complete-signup').send({
    signupToken, firstName: 'Google', lastName: 'Referral', phone: '0825550123', consent: true, referralCode,
  }).expect(200);
  for (const response of [standard, google]) {
    const [newUser] = await db.select().from(schema.users).where(eq(schema.users.id, response.body.user.id));
    assert.equal(newUser.referredById, affiliate.id);
  }
}

async function main() {
  const pg = new PGlite();
  const db = drizzle(pg, { schema });
  for (const migration of readMigrationFiles({ migrationsFolder: path.join(__dirname, '../drizzle') })) {
    for (const statement of migration.sql) if (statement.trim()) await pg.exec(statement);
  }
  const module = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider('DB_BUNDLE')
    .useValue({ db, pool: { end: () => pg.close() } }).compile();
  const app = module.createNestApplication({ rawBody: true, logger: false });
  configureApp(app);
  await app.init();
  const originalFetch = global.fetch;
  try {
    const email = 'reset-fixture@example.invalid';
    const previous = 'Fixture previous password 123';
    const next = 'Fixture updated password 456';
    const [account] = await db.insert(schema.users).values({
      firstName: 'Reset', lastName: 'Fixture', email, roles: ['ADMIN'], referralCode: 'RESET-HTTP',
      passwordHash: await bcrypt.hash(previous, 4),
    }).returning();
    const session = await app.get(AuthService).issueTokens(account);
    const http = () => request(app.getHttpServer());
    const root = '/auth/password-reset';
    delete process.env.PASSWORD_RESET_RESEND_KEY;
    delete process.env.PASSWORD_RESET_FROM_EMAIL;
    const unavailable = await http().post(root + '/request').send({ email }).expect(503);
    assert.equal(unavailable.body.code, 'FEATURE_UNAVAILABLE');
    assert.match(unavailable.body.message, /Password reset email is unavailable/);

    process.env.PASSWORD_RESET_RESEND_KEY = 'isolated-provider-key';
    process.env.PASSWORD_RESET_FROM_EMAIL = 'Test Sender <fixture@example.invalid>';
    const messages = [];
    global.fetch = async (url, options) => {
      assert.equal(url, 'https://api.resend.com/emails');
      messages.push(JSON.parse(options.body));
      return new Response(null, { status: 202 });
    };
    const other = await http().post(root + '/request').send({ email: 'absent@example.invalid' }).expect(200);
    const found = await http().post(root + '/request').send({ email: email.toUpperCase() }).expect(200);
    assert.deepEqual(found.body, other.body);
    assert.equal(messages.length, 1);
    assert.deepEqual(messages[0].to, [email]);
    const code = messages[0].text.match(/[A-Za-z0-9_-]{43}/)[0];
    const challenge = (await db.select().from(schema.authChallenges))[0];
    assert.notEqual(challenge.secretHash, code);
    assert.equal(challenge.payload.includes(code), false);

    await http().post(root + '/finish').send({ code, password: next }).expect(200);
    await http().post(root + '/finish').send({ code, password: next }).expect(400);
    await http().post('/auth/refresh').send({ refreshToken: session.refreshToken }).expect(401);
    await http().get('/me').set('Authorization', 'Bearer ' + session.accessToken).expect(401);
    await http().post('/auth/login').send({ identifier: email, password: previous }).expect(401);
    const login = await http().post('/auth/login').send({ identifier: email, password: next }).expect(200);
    assert.deepEqual(login.body.user.roles, ['ADMIN']);
    const [supervisor] = await db.insert(schema.users).values({
      firstName: 'Super', lastName: 'Admin', roles: ['SUPER_ADMIN', 'ADMIN'], referralCode: 'RESET-SUPER',
    }).returning();
    const staffPath = '/admin/users/' + supervisor.id + '/password';
    await http().post(staffPath).set('Authorization', 'Bearer ' + login.body.accessToken)
      .send({ password: 'Another fixture password 789' }).expect(403);
    const superSession = await app.get(AuthService).issueTokens(supervisor);
    await http().post('/admin/users/' + account.id + '/password').set('Authorization', 'Bearer ' + superSession.accessToken)
      .send({ password: 'Assisted fixture password 789' }).expect(200);
    await http().get('/me').set('Authorization', 'Bearer ' + login.body.accessToken).expect(401);

    console.log('PASS: one-time email reset, prior session revocation and supervised staff recovery.');
    await verifySixDigitReset(http, app, db, messages);
    console.log('PASS: six-digit code is account-bound, single use and locked after five incorrect attempts.');
    global.fetch = originalFetch;
    await verifyWalletFunding(http, app, db);
    console.log('PASS: current wallet funding terms, rejected stale consent and idempotent deposit.');
    await verifyCompletedIdentity(app, db, account);
    console.log('PASS: verified identity leads to affordability details with credit approval still pending.');
    await verifyAffiliateSignup(http, db);
    console.log('PASS: the affiliate URL attributes both password and Google registrations.');
  } finally {
    global.fetch = originalFetch;
    await app.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
