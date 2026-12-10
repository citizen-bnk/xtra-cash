const assert = require('node:assert/strict');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');
const { readMigrationFiles } = require('drizzle-orm/migrator');
const { drizzle } = require('drizzle-orm/pglite');
const { Test } = require('@nestjs/testing');
const request = require('supertest');
const { REQUIRED_DOCUMENTS } = require('@xtra/shared');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'isolated-lender-onboarding-test-secret';
process.env.RESEND_API_KEY = 'isolated-resend-test-key';
process.env.NOTIFICATION_FROM_EMAIL = 'notifications@notify.xtra-cash.com';
process.env.CUSTOMER_APP_URL = 'https://xtra-cash.com';
delete process.env.NOTIFICATION_EMAIL_NOT_BEFORE;
delete process.env.VAPID_PUBLIC_KEY;
delete process.env.VAPID_PRIVATE_KEY;

const schema = require('../dist/db/schema');
const { AppModule } = require('../dist/app.module');
const { configureApp } = require('../dist/setup');
const { AuthService } = require('../dist/auth/auth.service');

async function main() {
  const pg = new PGlite();
  const originalFetch = global.fetch;
  const emails = [];
  let app;
  global.fetch = async (url, options) => {
    assert.equal(url, 'https://api.resend.com/emails');
    emails.push(JSON.parse(options.body));
    return Response.json({ id: 'sandbox-email-' + emails.length });
  };
  try {
    const migrations = readMigrationFiles({ migrationsFolder: path.join(__dirname, '../drizzle') });
    for (const migration of migrations) {
      for (const statement of migration.sql) if (statement.trim()) await pg.exec(statement);
    }
    const db = drizzle(pg, { schema });
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider('DB_BUNDLE')
      .useValue({ db, pool: { query: (...args) => pg.query(...args), end: () => pg.close() } })
      .compile();
    app = module.createNestApplication({ rawBody: true, logger: false });
    configureApp(app);
    await app.init();
    const http = () => request(app.getHttpServer());
    const auth = token => ({ Authorization: 'Bearer ' + token });
    const check = status => response => assert.equal(response.status, status, JSON.stringify(response.body));
    const [admin] = await db.insert(schema.users).values({
      firstName: 'Test', lastName: 'Admin', roles: ['SUPER_ADMIN'], referralCode: 'ONBOARDADMIN',
    }).returning();
    const staff = auth((await app.get(AuthService).issueTokens(admin)).accessToken);
    const email = 'lender-onboarding@test.invalid';
    const { body: invite } = await http().post('/lender-onboarding/invitations').set(staff)
      .send({ name: 'Isolated Lender Ltd', email }).expect(check(201));
    const sent = emails.find(mail => mail.to.includes(email));
    assert.ok(sent, 'The invitation must be dispatched');
    const url = new URL(sent.text.match(/https:\/\/xtra-cash\.com\/lender-invite#invite=\S+/)[0]);
    const token = new URLSearchParams(url.hash.slice(1)).get('invite');
    await http().post('/lender-onboarding/open').send({ token }).expect(check(201));
    const password = 'Isolated-Test-Password-2026!';
    await http().post('/lender-onboarding/claim')
      .send({ token, firstName: 'Test', lastName: 'Lender', password, consent: true }).expect(check(201));
    await http().post('/lender-onboarding/open').send({ token }).expect(check(404));
    const { body: login } = await http().post('/auth/login').send({ identifier: email, password }).expect(check(200));
    const lender = auth(login.accessToken);
    await http().put('/lender/org').set(lender)
      .send({ name: 'Isolated Lender Ltd', contactEmail: email, contactPhone: '0820000123', ncrNumber: 'NCRCP-ISOLATED' }).expect(check(200));
    console.log('PASS: invitation dispatch, claim, replay rejection and sign-in');
    const upload = async type => (await http().post('/lender/documents').set(lender).field('type', type)
      .attach('file', Buffer.from('%PDF-1.4 isolated fixture'), { filename: 'test.pdf', contentType: 'application/pdf' })
      .expect(check(201))).body;
    const adminPath = '/admin/lenders/' + invite.id;
    const reviewDoc = (id, status, comment) => http().post(adminPath + '/documents/' + id).set(staff)
      .send({ status, comment }).expect(check(200));
    const submit = () => http().post('/lender/accreditation/submit').set(lender).send({ assisted: false }).expect(check(200));
    const review = (status, code) => http().post(adminPath + '/review').set(staff).send({ status }).expect(check(code));
    const original = [];
    for (const type of REQUIRED_DOCUMENTS) original.push(await upload(type));
    assert.equal((await submit()).body.accreditationStatus, 'SUBMITTED');
    await review('UNDER_REVIEW', 200);
    for (const doc of original) await reviewDoc(doc.id, 'ACCEPTED');
    const replacement = await upload(REQUIRED_DOCUMENTS[0]);
    await review('ACCREDITED', 400);
    await reviewDoc(replacement.id, 'REJECTED', 'Upload a clearer copy.');
    const { body: bell } = await http().get('/loan-operations/notifications').set(lender).expect(check(200));
    const correction = bell.notifications.find(n => n.cta === 'Upload replacement');
    assert.ok(correction, JSON.stringify({ bell: bell.notifications.map(n => [n.title,n.cta,n.url]), stored: (await pg.query('SELECT title,cta,path FROM activity_notifications')).rows }));
    assert.equal(correction.url, 'https://xtra-cash.com/lender/accreditation');
    const finalDoc = await upload(REQUIRED_DOCUMENTS[0]);
    await submit();
    await review('ACCREDITED', 400);
    await reviewDoc(finalDoc.id, 'ACCEPTED');
    assert.equal((await review('ACCREDITED', 200)).body.accreditationStatus, 'ACCREDITED');
    console.log('PASS: upload, review, correction CTA, stale approval protection and accreditation');
  } finally {
    global.fetch = originalFetch;
    if (app) await app.close();
    else await pg.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
