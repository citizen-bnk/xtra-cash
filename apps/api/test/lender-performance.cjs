// Real HTTP and PostgreSQL semantics, using an isolated in-memory database.
require('reflect-metadata');
const assert=require('node:assert/strict'),path=require('node:path');
const {PGlite}=require('@electric-sql/pglite'),{drizzle}=require('drizzle-orm/pglite'),{readMigrationFiles}=require('drizzle-orm/migrator');
const {Test}=require('@nestjs/testing'),request=require('supertest');
process.env.JWT_SECRET='isolated-performance-secret-more-than-32';process.env.IDENTITY_ENCRYPTION_KEY='isolated-launch-test-encryption-key-32';process.env.RATE_LIMIT_PER_MIN='100000';process.env.DEMO_MODE='false';
const schema=require('../dist/db/schema'),{AppModule}=require('../dist/app.module'),{configureApp}=require('../dist/setup'),{AuthService}=require('../dist/auth/auth.service');
(async()=>{
 const pg=new PGlite(),db=drizzle(pg,{schema});for (const migration of readMigrationFiles({ migrationsFolder: path.join(__dirname, '../drizzle') })) {
   for (const statement of migration.sql) if (statement.trim()) await pg.exec(statement);
 }
 const module=await Test.createTestingModule({imports:[AppModule]}).overrideProvider('DB_BUNDLE').useValue({db,pool:{query:(...args)=>pg.query(...args),end:()=>pg.close()}}).compile();
 const app=module.createNestApplication({logger:false,rawBody:true});configureApp(app);await app.listen(0,'127.0.0.1');
 try{
  const users=await db.insert(schema.users).values(['LENDER','LENDER','CONSUMER','ADMIN','SUPER_ADMIN'].map((role,i)=>({email:`perf${i}@example.test`,firstName:'Test',lastName:'Account',roles:[role],referralCode:`PERF${i}`}))).returning();
  const orgs=await db.insert(schema.lenderOrgs).values(users.slice(0,2).map((u,i)=>({ownerUserId:u.id,name:`Test lender ${i}`,contactEmail:u.email,contactPhone:'+27820000000',availableCents:100000,accreditationStatus:'ACCREDITED',ncrNumber:'NCRCP-TEST-'+i}))).returning();
  // These fixtures represent existing accredited lenders from before fee commitments were introduced.
  await pg.query('UPDATE lender_orgs SET fee_commitment_required=false WHERE id=ANY($1::text[])', [orgs.map(org => org.id)]);
  const headers=await Promise.all(users.map(async u=>({Authorization:`Bearer ${(await app.get(AuthService).issueTokens(u)).accessToken}`})));
  const http=()=>request(app.getHttpServer());
  // Use real JWT and PKCE verification with an isolated Google provider response.
  const { generateKeyPair, exportJWK, SignJWT } = await require('../dist/common/esm').loadJose();
  const { privateKey, publicKey } = await generateKeyPair('RS256', { extractable: true });
  const jwk = { ...await exportJWK(publicKey), kid: 'google-fixture', alg: 'RS256' };
  const env = { GOOGLE_CLIENT_ID: 'test-client', GOOGLE_CLIENT_SECRET: 'test-client-secret', LINKEDIN_CLIENT_ID: 'test-linkedin-client', LINKEDIN_CLIENT_SECRET: 'test-linkedin-client-secret', AUTH_WEB_ORIGIN: 'https://auth.example.test' };
  const previous = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env, env);
  const realFetch = global.fetch;
  let authUrl, claims;
  global.fetch = async (url, options) => {
    const address = String(url);
    if (address === 'https://www.googleapis.com/oauth2/v3/certs' || address === 'https://www.linkedin.com/oauth/openid/jwks') return Response.json({ keys: [jwk] });
    assert.ok(address === 'https://oauth2.googleapis.com/token' || address === 'https://www.linkedin.com/oauth/v2/accessToken');
    assert.equal(options.body.get('redirect_uri'), authUrl.searchParams.get('redirect_uri'));
    assert.equal(require('node:crypto').createHash('sha256').update(options.body.get('code_verifier')).digest('base64url'), authUrl.searchParams.get('code_challenge'));
    const isLinkedIn = address === 'https://www.linkedin.com/oauth/v2/accessToken';
    const idToken = await new SignJWT({ nonce: authUrl.searchParams.get('nonce'), given_name: 'Test', family_name: 'Customer', ...claims })
      .setProtectedHeader({ alg: 'RS256', kid: jwk.kid }).setIssuer(isLinkedIn ? 'https://www.linkedin.com' : 'https://accounts.google.com')
      .setAudience(isLinkedIn ? env.LINKEDIN_CLIENT_ID : env.GOOGLE_CLIENT_ID).setIssuedAt().setExpirationTime('5m').sign(privateKey);
    return Response.json({ id_token: idToken });
  };
  try {
    const start = '/auth/passwordless/google/start', finish = '/auth/passwordless/social/finish';
    await http().post(start).send({ client: 'native', intent: 'signup' }).expect(400);
    async function begin(client, intent) {
      const { body } = await http().post(start).send({ client, intent, ...(intent === 'signup' ? { consent: true } : {}) }).expect(200);
      authUrl = new URL(body.url);
      assert.equal(authUrl.origin, 'https://accounts.google.com');
      assert.equal(authUrl.searchParams.get('scope'), 'openid profile email');
      assert.equal(authUrl.searchParams.get('redirect_uri'), env.AUTH_WEB_ORIGIN + (client === 'native' ? '/auth/mobile-google' : '/auth/callback'));
      assert.equal(authUrl.searchParams.has('binding'), false);
      return { code: 'isolated-provider-code', state: body.state, binding: body.binding };
    }
    claims = { sub: 'google-test-user', email: 'google@example.test', email_verified: true };
    const signup = await begin('native', 'signup');
    await http().post(finish).send({ ...signup, binding: 'b'.repeat(43) }).expect(401);
    const joined = (await http().post(finish).send(signup).expect(200)).body;
    assert.deepEqual(joined.user.roles, ['CONSUMER']);
    assert.equal(joined.user.email, claims.email);
    await http().post(finish).send(signup).expect(401);
    const login = (await http().post(finish).send(await begin('web', 'login')).expect(200)).body;
    assert.equal(login.user.id, joined.user.id);
    claims = { sub: 'google-existing-email', email: users[2].email, email_verified: true };
    const existingGoogle = (await http().post(finish).send(await begin('web', 'signup')).expect(200)).body;
    assert.equal(existingGoogle.existingAccount, true);
    claims = { sub: 'google-unverified', email: 'unverified@example.test', email_verified: false };
    await http().post(finish).send(await begin('native', 'signup')).expect(401);
    console.log('PASS: Google signup, returning login, PKCE, one-time state, and protection of existing accounts.');

    const linkedinStart = '/auth/passwordless/social-account/start';
    assert.equal((await http().get('/auth/passwordless/configuration').expect(200)).body.linkedin, false);
    await http().post(linkedinStart).send({ provider: 'linkedin', client: 'web', intent: 'login' }).expect(503);
    const linkedinControl = '/admin/launch-controls/linkedinSignIn';
    const linkedinCurrent = (await http().get('/admin/launch-controls').set(headers[4]).expect(200)).body.find(row => row.feature === 'linkedinSignIn');
    assert.equal(linkedinCurrent.mode, 'OFF');
    const linkedinLive = (await http().put(linkedinControl).set(headers[4]).send({ mode: 'LIVE', expectedMode: linkedinCurrent.mode, expectedChangedAt: linkedinCurrent.changedAt, reasonCode: 'LAUNCH_READY' }).expect(200)).body;
    assert.equal((await http().get('/auth/passwordless/configuration').expect(200)).body.linkedin, true);
    async function beginLinkedIn(client, intent) {
      const { body } = await http().post(linkedinStart).send({ provider: 'linkedin', client, intent, ...(intent === 'signup' ? { consent: true } : {}) }).expect(200);
      authUrl = new URL(body.url);
      assert.equal(authUrl.origin, 'https://www.linkedin.com');
      assert.equal(authUrl.searchParams.get('scope'), 'openid profile email');
      assert.equal(authUrl.searchParams.get('redirect_uri'), env.AUTH_WEB_ORIGIN + (client === 'native' ? '/auth/mobile-linkedin' : '/auth/callback'));
      assert.equal(authUrl.searchParams.has('binding'), false);
      return { code: 'isolated-linkedin-code', state: body.state, binding: body.binding };
    }
    claims = { sub: 'linkedin-new-user', email: 'linkedin@example.test', email_verified: true };
    const pendingLinkedInSignup = (await http().post(finish).send(await beginLinkedIn('web', 'login')).expect(200)).body;
    assert.equal(pendingLinkedInSignup.signupRequired, true);
    assert.equal(pendingLinkedInSignup.existingAccount, false);
    const linkedInAccount = (await http().post('/auth/passwordless/social-account/complete-signup').send({
      provider: 'linkedin', signupToken: pendingLinkedInSignup.signupToken, firstName: 'LinkedIn', lastName: 'Customer', phone: '0821234567', consent: true,
    }).expect(200)).body;
    assert.equal(linkedInAccount.user.email, claims.email);
    const linkedinLogin = (await http().post(finish).send(await beginLinkedIn('native', 'login')).expect(200)).body;
    assert.equal(linkedinLogin.user.id, linkedInAccount.user.id);
    claims = { sub: 'linkedin-existing-email', email: users[2].email, email_verified: true };
    const existingLinkedIn = (await http().post(finish).send(await beginLinkedIn('web', 'login')).expect(200)).body;
    assert.equal(existingLinkedIn.existingAccount, true);
    const linkedinPaused = (await http().put(linkedinControl).set(headers[4]).send({ mode: 'MAINTENANCE', expectedMode: linkedinLive.mode, expectedChangedAt: linkedinLive.changedAt, reasonCode: 'MAINTENANCE' }).expect(200)).body;
    assert.equal((await http().get('/auth/passwordless/configuration').expect(200)).body.linkedin, false);
    await http().post(linkedinStart).send({ provider: 'linkedin', client: 'web', intent: 'login' }).expect(503);
    await http().put(linkedinControl).set(headers[4]).send({ mode: 'LIVE', expectedMode: linkedinPaused.mode, expectedChangedAt: linkedinPaused.changedAt, reasonCode: 'LAUNCH_READY' }).expect(200);
    console.log('PASS: LinkedIn web/native OAuth, PKCE, signup, returning login, existing-account safety and launch-control pause/re-enable.');
  } finally {
    global.fetch = realFetch;
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
  const controls = '/admin/launch-controls';
  const loanControl = controls + '/personalLoans';
  const pause = { mode: 'MAINTENANCE', expectedMode: 'LIVE', expectedChangedAt: null, reasonCode: 'MAINTENANCE' };
  await http().get(controls).expect(401);
  await http().get(controls).set(headers[3]).expect(403);
  await http().put(loanControl).set(headers[3]).send(pause).expect(403);
  assert.equal((await http().get('/launch-status').expect(200)).body.personalLoans, 'LIVE');
  await http().put(controls + '/unknown').set(headers[4]).send(pause).expect(400);
  const paused = (await http().put(loanControl).set(headers[4]).send(pause).expect(200)).body;
  await http().put(loanControl).set(headers[4]).send(pause).expect(409);
  assert.equal((await http().get('/launch-status').expect(200)).body.personalLoans, 'MAINTENANCE');
  assert.match((await http().post('/personal-loans/precheck').send({}).expect(503)).body.message, /temporarily unavailable/);
  await http().post('/personal-loans/applications').set(headers[2]).send({}).expect(503);
  await http().get('/personal-loans/applications').set(headers[2]).expect(200);
  const disabled = (await http().put(loanControl).set(headers[4]).send({
    mode: 'OFF', expectedMode: paused.mode, expectedChangedAt: paused.changedAt, reasonCode: 'NOT_LAUNCHED',
  }).expect(200)).body;
  await http().post('/personal-loans/precheck').send({}).expect(503);
  await http().put(loanControl).set(headers[4]).send({
    mode: 'LIVE', expectedMode: disabled.mode, expectedChangedAt: disabled.changedAt, reasonCode: 'LAUNCH_READY',
  }).expect(200);
  await http().post('/personal-loans/precheck').send({}).expect(400);
  const audit = await pg.query("select actor_id, meta from audit_logs where action='launch_feature.changed'");
  assert.equal(audit.rows.length, 6);
  assert.ok(audit.rows.every(row => row.actor_id === users[4].id && row.meta.reason));
  console.log('PASS: super-admin launch control, audit, stale update, pause, disable and re-enable without blocking existing requests.');

  await http().get('/lender/performance').expect(401);await http().get('/lender/performance').set(headers[2]).expect(403);
  assert.equal((await http().get('/lender/performance').set(headers[1]).expect(200)).body.totals.fundedLoans,0);
  for(const [i,product] of ['BNPL','PERSONAL','BUSINESS','BNPL'].entries()){
   const lenderId=orgs[i===3?1:0].id;
   const [offer]=await db.insert(schema.loanOffers).values({lenderId,name:`Fixture ${product}`,productType:product,monthlyInterestRateBps:200,termMonths:2,maxAmountPerUserCents:100000}).returning();
   const [loan]=await db.insert(schema.loans).values({userId:users[2].id,lenderId,offerId:offer.id,principalCents:100000,totalRepayableCents:120000,outstandingCents:100000,monthlyInterestRateBps:200,termMonths:2,initiationFeeCents:0,monthlyServiceFeeCents:0,createdAt:new Date(Date.now()-86400000)}).returning();
   await db.insert(schema.installments).values({loanId:loan.id,seq:1,dueDate:new Date(Date.now()+30*86400000),amountCents:120000});
   await db.insert(schema.repayments).values({loanId:loan.id,amountCents:10000,lenderShareCents:9500,platformShareCents:500,method:'ISOLATED'});
  }
  const [application] = await db.insert(schema.personalLoanApplications).values({
   userId: users[2].id, amountCents: 100000, termMonths: 3, purpose: 'Other',
   monthlyIncomeCents: 200000, monthlyExpensesCents: 150000, idempotencyKey: 'isolated-one-off-offer', consentAt: new Date(),
  }).returning();
  const { loanCompetitions } = require('../dist/personal-loans/lender-ai.schema');
  await db.insert(loanCompetitions).values({ applicationId: application.id, releasedBy: users[2].id, authorityReference: 'APPLICANT_SUBMISSION' });
  const lenderNotice = (await http().get('/loan-operations/notifications').set(headers[0]).expect(200)).body.notifications
   .find(item => item.kind === 'ACTIVITY' && item.title === 'New loan request');
  assert.ok(lenderNotice.url.endsWith('/lender/applications/' + application.id));
  await http().post('/loan-operations/notifications/read').set(headers[0]).send({key:lenderNotice.key}).expect(201);
  assert.ok((await http().get('/loan-operations/notifications').set(headers[0]).expect(200)).body.notifications.find(item => item.key === lenderNotice.key).read);
  const sendOffer = '/loan-operations/applications/' + application.id + '/offer';
  const offerList = '/loan-operations/competitions/' + application.id + '/offers';
  const pricing = { amountCents: 100000, termMonths: 3, monthlyInterestRateBps: 0, initiationFeeCents: 0, monthlyServiceFeeCents: 0 };
  await http().post(sendOffer).set(headers[2]).send(pricing).expect(403);
  await http().post(sendOffer).set(headers[0]).send({ ...pricing, termMonths: 4 }).expect(409);
  const first = (await http().post(sendOffer).set(headers[0]).send(pricing).expect(201)).body;
  const current = (await http().post(sendOffer).set(headers[0]).send({ ...pricing, initiationFeeCents: 1000 }).expect(201)).body;
  assert.notEqual(first.id, current.id);
  const offers = (await http().get(offerList).set(headers[2]).expect(200)).body;
  assert.equal(offers.length, 2);
  assert.equal(offers[0].id, first.id);
  assert.equal(offers[1].totalRepayableCents, 101000);
  const notices = (await http().get('/loan-operations/notifications').set(headers[2]).expect(200)).body;
  assert.ok(notices.notifications.some(notice => notice.title === 'Your loan offer is ready'));
  assert.ok(offers.every(offer => /verification/i.test(offer.selectionIssue)));
  await db.update(schema.loanOffers).set({active:false}).where(require('drizzle-orm').eq(schema.loanOffers.id, first.offerId));
  await http().post(offerList + '/' + first.id + '/select').set(headers[2]).send({}).expect(409);
  const pendingIdentity = await http().post(offerList + '/' + current.id + '/select').set(headers[2]).send({}).expect(409);
  assert.match(pendingIdentity.body.message, /verification/i);
  assert.equal((await db.query.personalLoanApplications.findFirst()).lenderId, null);
  const { eq } = require('drizzle-orm');
  const borrowerId = users[2].id;
  const profile = { monthlyIncomeCents: 10000000, monthlyExpensesCents: 1000000 };
  await db.update(schema.users).set({ profileComplete: true }).where(eq(schema.users.id, borrowerId));
  await db.update(schema.personalLoanApplications).set(profile).where(eq(schema.personalLoanApplications.id, application.id));
  await db.insert(schema.kycProfiles).values({
   userId: borrowerId, idNumber: 'isolated-id', dateOfBirth: new Date('1993-01-01T00:00:00Z'),
   province: 'Gauteng', employmentStatus: 'EMPLOYED_FULL_TIME', consentAt: new Date(), status: 'VERIFIED', ...profile,
  });
  await db.insert(schema.personalVerifications).values({
   userId: borrowerId, identityType: 'ID', identityNumber: 'isolated-id', mobile: '+27820000000',
   address: 'Isolated address', identityFileKey: 'isolated-id.jpg', addressFileKey: 'isolated-address.jpg',
   consentAt: new Date(), status: 'VERIFIED',
  });
  // Multiple alternatives from each lender remain visible, including beyond the old three-offer cap.
  for (let i=0;i<3;i++) await http().post(sendOffer).set(headers[i % 2]).send({...pricing,initiationFeeCents:2000+i*100}).expect(201);
  await pg.query('UPDATE lender_orgs SET available_cents=0');
  const available = (await http().get(offerList).set(headers[2]).expect(200)).body;
  assert.equal(available.length,4);
  assert.ok(available.every(offer => offer.selectionIssue === null));
  await db.update(schema.personalLoanApplications).set({monthlyExpensesCents:profile.monthlyIncomeCents}).where(eq(schema.personalLoanApplications.id,application.id));
  assert.match((await http().get(offerList).set(headers[2]).expect(200)).body.find(o=>o.id===current.id).selectionIssue,/affordability/i);
  await http().post(offerList + '/' + current.id + '/select').set(headers[2]).send({}).expect(409);
  await db.update(schema.personalLoanApplications).set(profile).where(eq(schema.personalLoanApplications.id,application.id));
  // A configured personal exposure limit must still block a deposit-funded offer.
  await pg.query('INSERT INTO lender_capacity(lender_id,personal_limit,personal_committed,bnpl_limit,bnpl_committed,guarantee_limit,bnpl_customer_limit) VALUES($1,50000,0,0,0,0,0) ON CONFLICT(lender_id) DO UPDATE SET personal_limit=50000', [orgs[0].id]);
  assert.match((await http().get(offerList).set(headers[2]).expect(200)).body.find(o=>o.id===current.id).selectionIssue,/capacity/i);
  await http().post(offerList + '/' + current.id + '/select').set(headers[2]).send({}).expect(409);
  await pg.query('UPDATE lender_capacity SET personal_limit=200000 WHERE lender_id=$1', [orgs[0].id]);
  // Applicant choices and lender conversations are private, persistent and retry safe.
  const messagePath = '/loan-operations/competitions/' + application.id + '/lenders/' + orgs[0].id + '/messages';
  const message = {body:'Can we discuss the repayment date?',clientKey:require('node:crypto').randomUUID()};
  await http().post(messagePath).set(headers[1]).send(message).expect(404);
  await http().get(messagePath).set(headers[1]).expect(404);
  await http().post(messagePath).set(headers[2]).send({...message,body:' '}).expect(400);
  await http().post(messagePath).set(headers[2]).send(message).expect(201);
  await http().post(messagePath).set(headers[2]).send(message).expect(201);
  await http().post(messagePath).set(headers[2]).send({...message,body:'Changed retry'}).expect(409);
  const received = (await http().get(messagePath).set(headers[0]).expect(200)).body;
  assert.equal(received.length,1); assert.equal(received[0].mine,false);
  await http().post(messagePath).set(headers[0]).send({body:'Yes, please suggest a date.',clientKey:require('node:crypto').randomUUID()}).expect(201);
  const replies = (await http().get(messagePath).set(headers[2]).expect(200)).body;
  assert.equal(replies.length,2); assert.equal(replies[0].mine,true); assert.equal(replies[1].mine,false);
  assert.ok((await http().get('/loan-operations/notifications').set(headers[2]).expect(200)).body.notifications.some(n=>n.title==='Your lender sent you a message'));
  const declineId=available.find(o=>o.id!==current.id).id;
  await http().post(offerList+'/'+declineId+'/decline').set(headers[0]).send({}).expect(404);
  await http().post(offerList+'/'+declineId+'/decline').set(headers[2]).send({}).expect(201);
  await http().post(offerList+'/'+declineId+'/decline').set(headers[2]).send({}).expect(201);
  const remaining=(await http().get(offerList).set(headers[2]).expect(200)).body;
  assert.equal(remaining.length,3); assert.ok(!remaining.some(o=>o.id===declineId));
  await http().post(offerList+'/'+declineId+'/select').set(headers[2]).send({}).expect(409);
  console.log('PASS: decline removes only its offer; private two-way lender messages persist once and notify the recipient.');
  // Launch rehearsal must allow verified test accounts to review and sign in production mode.
  await db.update(schema.users).set({firstName:'Demo Applicant',email:'launch-rehearsal@example.invalid'}).where(eq(schema.users.id,borrowerId));
  const priorNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV='production';
  const choices = await Promise.all([0,1].map(() => http().post(offerList + '/' + current.id + '/select').set(headers[2]).send({})));
  assert.deepEqual(choices.map(r=>r.status).sort(),[201,409]);
  assert.equal((await db.query.personalLoanApplications.findFirst()).status, 'OFFERED');
  process.env.NODE_ENV=priorNodeEnv;
  assert.deepEqual((await http().get(offerList).set(headers[2]).expect(200)).body,[]);
  await http().post(offerList+'/'+remaining.find(o=>o.id!==current.id).id+'/select').set(headers[2]).send({}).expect(409);
  await http().post(offerList+'/'+current.id+'/decline').set(headers[2]).send({}).expect(409);
  assert.equal((await http().get(messagePath).set(headers[2]).expect(200)).body.length,2);
  console.log('PASS: offer without evidence or product, borrower notification, old-quote rejection, verification gate, and agreement preparation.');
  const before=await db.query.loans.findMany();
  const response=await http().get(`/lender/performance?lenderId=${orgs[1].id}`).set(headers[0]).expect(200);
  assert.match(response.headers['cache-control'],/private, no-store/);
  assert.equal(response.body.totals.fundedLoans,3);assert.equal(response.body.totals.advancedCents,300000);assert.equal(response.body.totals.netReceivedCents,28500);
  assert(response.body.totals.estimatedAccruedMicros>0);assert.equal(response.body.models.find(m=>m.product==='BUSINESS').fundedLoans,1);
  const filtered=(await http().get('/lender/loans?product=BUSINESS').set(headers[0]).expect(200)).body;assert.equal(filtered.total,1);assert.equal(filtered.items[0].lenderId,orgs[0].id);
  await http().get('/lender/loans?product=INVALID').set(headers[0]).expect(400);
  assert.deepEqual(await db.query.loans.findMany(),before);
  console.log('PASS: lender performance authentication, role enforcement, tenant isolation, four product groups, actual net receipts, read-only snapshot, empty book and filtered loan links.');
  process.env.PERSONAL_AGREEMENTS_ENABLED = 'true';
  process.env.WALLET_DEPOSIT_BANK_DETAILS = 'Isolated settlement account';
  const password = 'Fixture-only-password-123';
  const signature = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQAAAABACAAAAADQNvZiAAAA7ElEQVR4nO3ZkQLCAABF0cfjOI7jOI7HcRzHcRzHcTwej8d9Qp9xoMdHrt9k2Gx3+8PxNJ4v19v98Xy9P9O8rN8/gegADdEBGqIDNEQHaIgO0BAdoCE6QEN0gIboAA3RARqiAzREB2iIDtAQHaAhOkBDdIAGHqAhOkBDdICG6AAN0QEaogM0RAdw4AEYogM0dIzoAA0dIzpAQ8eIDtDQMaIDNHSM6AANHSM6QEPHiA7Q0DGiAzTwAA0dIzpAQ8eIDtDQMaIDOPAADB0jOkBDx4gO0NAxogM0dIzoAA0dIzpAQ8eIDtDQMaIDNPwA0H3+YhQmS8UAAAAASUVORK5CYII=';
  await db.update(schema.users).set({passwordHash:await require('bcryptjs').hash(password,4)}).where(eq(schema.users.id,borrowerId));
  const applicationUrl = '/personal-loans/applications/' + application.id;
  const agreement = (await http().get(applicationUrl).set(headers[2]).expect(200)).body.agreement;
  assert.equal((await http().get('/me/signature').set(headers[0]).expect(200)).body.signature,null);
  await http().post(applicationUrl + '/lender-sign').set(headers[0]).send({digest:agreement.digest,accepted:true,signature,saveProfile:false}).expect(201);
  process.env.NODE_ENV='production';
  await http().post(applicationUrl + '/accept').set(headers[2]).send({digest:agreement.digest,acknowledged:true,password,signature,saveProfile:true}).expect(201);
  assert.equal((await http().get('/me/signature').set(headers[2]).expect(200)).body.signature,signature);
  process.env.NODE_ENV=priorNodeEnv;
  const accepted = (await http().get('/loan-operations/notifications').set(headers[0]).expect(200)).body.notifications;
  assert.ok(accepted.some(item => item.title === 'Applicant signed your loan agreement'));
  const reference=(await http().get(applicationUrl).set(headers[3]).expect(200)).body.depositReference;
  const proofUrl='/disbursement-proof/'+application.id;
  const pdf=Buffer.from('%PDF-1.4 isolated proof');
  await http().post(proofUrl).set(headers[2]).attach('file',pdf,'payout.pdf').expect(403);
  await http().post(proofUrl).set(headers[3]).attach('file',Buffer.from('not a PDF'),'payout.pdf').expect(400);
  const proof=(await http().post(proofUrl).set(headers[3]).attach('file',pdf,'payout.pdf').expect(201)).body;
  assert.equal((await http().post(proofUrl).set(headers[3]).attach('file',pdf,'payout.pdf').expect(201)).body.id,proof.id);
  await http().get(proofUrl+'/'+proof.id).set(headers[2]).expect(403);
  await http().get(proofUrl+'/'+proof.id).set(headers[3]).expect(200);
  assert.equal((await db.select().from(schema.loans)).length,before.length);
  const mockFetch=global.fetch;
  const secret=Buffer.alloc(32,42);
  process.env.DISBURSEMENT_PROOF_WEBHOOK_SECRET='whsec_'+secret.toString('base64');
  process.env.DISBURSEMENT_PROOF_INBOX='proof@test.invalid';
  process.env.DISBURSEMENT_PROOF_RESEND_KEY='test';
  try {
    global.fetch=async url=>String(url).startsWith('https://api.resend.com/')?Response.json({data:[
      {id:'728f588b-a43d-459a-8e42-2bce0786ce19',filename:'mailed.pdf',size:pdf.length,content_type:'application/pdf',
        content_disposition:'attachment',download_url:'https://cdn.resend.app/fixture.pdf'},
    ]}):new Response(pdf);
    const webhook='/disbursement-proof/inbound/email';
    const event=JSON.stringify({type:'email.received',data:{email_id:'7ab56b23-8484-4d50-844b-358cdbe5caab',to:['proof@test.invalid'],subject:'Payment '+reference}});
    const timestamp=String(Math.floor(Date.now()/1000)),messageId='proof-isolated';
    const signature=require('node:crypto').createHmac('sha256',secret).update(messageId+'.'+timestamp+'.'+event).digest('base64');
    await http().post(webhook).type('json').send(event).expect(401);
    const call=()=>http().post(webhook).set({'svix-id':messageId,'svix-timestamp':timestamp,'svix-signature':'v1,'+signature}).type('json').send(event);
    assert.equal((await call().expect(200)).body.attached,1);
    assert.equal((await call().expect(200)).body.attached,0);
    assert.equal((await http().get(proofUrl).set(headers[3]).expect(200)).body.proofs.length,2);
  } finally {
    global.fetch=mockFetch;
    delete process.env.DISBURSEMENT_PROOF_INBOX;delete process.env.DISBURSEMENT_PROOF_WEBHOOK_SECRET;delete process.env.DISBURSEMENT_PROOF_RESEND_KEY;
  }
  const paidOn=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Johannesburg',dateStyle:'short'}).format(new Date());
  const payout={confirmed:true,route:'WALLET_DEPOSIT',bankReference:'isolated-loan-disbursement',amountCents:100000,paidOn};
  await http().post(applicationUrl+'/external-payment').set(headers[3]).send({...payout,amountCents:9999}).expect(400);
  await http().post(applicationUrl+'/external-payment').set(headers[3]).send(payout).expect(201);
  await http().post(applicationUrl+'/external-payment').set(headers[3]).send(payout).expect(201);
  await http().post(applicationUrl+'/external-payment').set(headers[3]).send({...payout,route:'DIRECT_BANK'}).expect(409);
  await http().post('/money/wallet/deposits/credit/'+borrowerId).set(headers[4])
    .send({amountCents:100000,bankReference:payout.bankReference,confirmed:true,note:'same receipt'}).expect(409);
  console.log('PASS: protected proof upload, signed inbound receipt matching and idempotent payout recording.');
  const deposits = '/me/wallet/deposits';
  const deposit = (await http().post(deposits).set(headers[2]).send({amountCents:5000,clientKey:'test-deposit-key',termsAccepted:true,termsVersion:'1.0-2026-12-11'}).expect(201)).body;
  const confirmationUrl = '/money/wallet/deposits/' + deposit.id + '/decision';
  const confirmation={action:'CONFIRM',note:'Reconciled bank statement',bankReference:'isolated-bank-receipt'};
  await http().post(confirmationUrl).set(headers[3]).send(confirmation).expect(201);
  await http().post(confirmationUrl).set(headers[3]).send(confirmation).expect(201);
  assert.equal((await http().get(deposits).set(headers[2]).expect(200)).body.walletCents,105000);
  assert.ok((await pg.query("select count(*)::int as n from notification_deliveries where channel='EMAIL'")).rows[0].n >= 8);
  const creditWallet = '/money/wallet/deposits/credit/' + borrowerId;
  const settled = {amountCents:2500,bankReference:'settled-bank-receipt',note:'Matched settlement account entry',confirmed:true};
  await http().post(creditWallet).set(headers[3]).send(settled).expect(403);
  await http().post(creditWallet).set(headers[4]).send({...settled,confirmed:false}).expect(400);
  await http().post(creditWallet).set(headers[4]).send({...settled,bankReference:confirmation.bankReference}).expect(409);
  const credited = (await http().post(creditWallet).set(headers[4]).send(settled).expect(201)).body;
  assert.equal(credited.walletCents,107500);
  const retried = (await http().post(creditWallet).set(headers[4]).send(settled).expect(201)).body;
  assert.deepEqual(retried,credited);
  await http().post(creditWallet).set(headers[4]).send({...settled,amountCents:2600}).expect(409);
  const overview = (await http().get(deposits).set(headers[2]).expect(200)).body;
  assert.equal(overview.walletCents,107500);
  assert.ok(overview.deposits.some(item => item.reference === credited.reference && item.status === 'CONFIRMED'));
  const walletNotice = (await http().get('/loan-operations/notifications').set(headers[2]).expect(200)).body.notifications;
  assert.ok(walletNotice.some(item => item.url?.endsWith('/app/wallet') && item.title === 'Wallet top-up confirmed'));
  console.log('PASS: super admin settled deposit is credited once, appears in the wallet and sends a wallet alert.');
  console.log('PASS: submission and signing alerts, saved signature, confirmed lender funding, and wallet top-up without double credit.');

  // Wallet loan-bill payment retries must apply a single debit and preserve ownership.
  const payable = (await db.select().from(schema.loans))[0];
  const beforeWallet = (await http().get('/wallet').set(headers[2]).expect(200)).body.availableCents;
  const repayment = {amountCents:10000,idempotencyKey:'loan-bill-payment-001'};
  await http().post('/me/loans/'+payable.id+'/repay').set(headers[0]).send(repayment).expect(404);
  await http().post('/me/loans/'+payable.id+'/repay').set(headers[2]).send(repayment).expect(200);
  await http().post('/me/loans/'+payable.id+'/repay').set(headers[2]).send(repayment).expect(200);
  await http().post('/me/loans/'+payable.id+'/repay').set(headers[2]).send({...repayment,amountCents:20000}).expect(409);
  assert.equal((await http().get('/wallet').set(headers[2]).expect(200)).body.availableCents,beforeWallet-10000);
  assert.equal((await db.select().from(schema.repayments).where(eq(schema.repayments.idempotencyKey,repayment.idempotencyKey))).length,1);
  console.log('PASS: wallet loan repayment, one debit on retry, changed-amount rejection and ownership.');
  const walletBeforeRecoveryFixture = (await http().get('/wallet').set(headers[2]).expect(200)).body.availableCents;
  const loanService=app.get(require('../dist/consumer/loans.service').LoansService);
  const [arrearsLoan]=await db.insert(schema.loans).values({userId:borrowerId,lenderId:orgs[0].id,offerId:payable.offerId,
    principalCents:5000,totalRepayableCents:5000,outstandingCents:5000,monthlyInterestRateBps:0,termMonths:2,initiationFeeCents:0,monthlyServiceFeeCents:0}).returning();
  await db.insert(schema.installments).values([
    {loanId:arrearsLoan.id,seq:1,dueDate:new Date(Date.now()-86400000),amountCents:1500,status:'OVERDUE'},
    {loanId:arrearsLoan.id,seq:2,dueDate:new Date(Date.now()+86400000),amountCents:3500}
  ]);
  await db.update(schema.users).set({walletBalanceCents:800}).where(eq(schema.users.id,borrowerId));
  const mandate='/wallet-recovery/loans/'+arrearsLoan.id;
  await http().post(mandate).set(headers[2]).send({enabled:true}).expect(201);
  await loanService.recoverWalletArrears();
  assert.equal((await http().get('/wallet').set(headers[2]).expect(200)).body.availableCents,800);
  const queue=(await http().get('/wallet-recovery/notices').set(headers[3]).expect(200)).body.find(row=>row.loan_id===arrearsLoan.id);
  await http().post('/wallet-recovery/notices/'+queue.id).set(headers[3]).send({reference:'isolated-delivered-notice',deliveredAt:new Date().toISOString(),confirmed:true}).expect(201);
  await loanService.recoverWalletArrears(new Date(Date.now()+1000));
  await loanService.recoverWalletArrears(new Date(Date.now()+1000));
  assert.equal((await http().get('/wallet').set(headers[2]).expect(200)).body.availableCents,0);
  assert.equal((await http().get('/me/loans/'+arrearsLoan.id).set(headers[2]).expect(200)).body.outstandingCents,4200);
  await http().post(mandate).set(headers[2]).send({enabled:false}).expect(201);
  await db.update(schema.users).set({walletBalanceCents:4200}).where(eq(schema.users.id,borrowerId));
  await loanService.recoverWalletArrears(new Date(Date.now()+1000));
  assert.equal((await http().get('/wallet').set(headers[2]).expect(200)).body.availableCents,4200);
  await http().post('/me/loans/'+arrearsLoan.id+'/repay').set(headers[2]).send({amountCents:4200,idempotencyKey:'settle-arrears-fixture'}).expect(200);
  const complete=await pg.query('SELECT title FROM activity_notifications WHERE event_key=$1',['loan-settled:'+arrearsLoan.id]);
  assert.equal(complete.rows.length,1);
  assert.match(complete.rows[0].title,/Congratulations/);
  console.log('PASS: notice gating, partial wallet recovery, revocation and one payoff notification.');
  await db.update(schema.users).set({walletBalanceCents:walletBeforeRecoveryFixture}).where(eq(schema.users.id,borrowerId));


  const aiSchema = require('../dist/personal-loans/lender-ai.schema');
  const {createHmac} = require('node:crypto');
  process.env.LENDER_AUTO_OFFERS_ENABLED='true';
  process.env.LENDER_ASSESSMENT_WEBHOOK_SECRET='isolated-assessment-provider-secret-32';
  await pg.query('UPDATE lender_orgs SET available_cents=10000000 WHERE id=ANY($1::text[])',[orgs.map(o=>o.id)]);
  const products = await db.insert(schema.loanOffers).values([100,200].map((rate,index)=>({
    lenderId:orgs[0].id,name:'Goal product '+index,productType:'PERSONAL',active:true,incomeMultiple:0,
    termMonths:3,monthlyInterestRateBps:rate,initiationFeeCents:0,monthlyServiceFeeCents:0,
    minAmountCents:50000,maxAmountPerUserCents:200000,minMonthlyIncomeCents:0,minCreditScore:0,
  }))).returning();
  const [otherProduct]=await db.insert(schema.loanOffers).values({
    lenderId:orgs[1].id,name:'Second lender product',productType:'PERSONAL',active:true,incomeMultiple:0,
    termMonths:3,monthlyInterestRateBps:150,minAmountCents:50000,maxAmountPerUserCents:200000,
  }).returning();
  const policy={mode:'AUTO_OFFER',offerId:products[0].id,productIds:[products[1].id],amountLimitCents:200000,
    dailyOfferLimit:10,expiryHours:24,legalReference:'TEST-LEGAL-APPROVED',
    agreementTerms:'Isolated test lender approved agreement. '.repeat(6),automationReviewReference:'TEST-AUTOMATION',confirmed:true};
  await http().put('/lender/ai/settings').set(headers[1]).send({...policy,offerId:otherProduct.id,productIds:[],version:0,goal:'COMPETITIVE_PRICE'}).expect(200);
  let version=0;
  for(const [goal,product] of [['COMPETITIVE_PRICE',products[0]],['MAXIMISE_RETURN',products[1]]]){
    const settings=(await http().put('/lender/ai/settings').set(headers[0]).send({...policy,version,goal}).expect(200)).body;
    version=settings.version;
    const [goalApp]=await db.insert(schema.personalLoanApplications).values({
      userId:borrowerId,amountCents:100000,termMonths:3,purpose:'Other',monthlyIncomeCents:10000000,
      monthlyExpensesCents:1000000,idempotencyKey:'goal-'+goal,consentAt:new Date(),
    }).returning();
    await db.insert(aiSchema.loanCompetitions).values({applicationId:goalApp.id,releasedBy:borrowerId,authorityReference:'APPLICANT_SUBMISSION'});
    for(const offer of products){
      const evidence={eventId:'assessment-'+goal+'-'+offer.id,applicationId:goalApp.id,lenderId:orgs[0].id,
        offerId:offer.id,assessmentReference:'TEST-ASSESSMENT',mandateReference:'TEST-MANDATE',
        assessedAt:new Date(Date.now()-60000).toISOString(),expiresAt:new Date(Date.now()+86400000).toISOString(),
        decision:'APPROVED',checks:{identity:true,income:true,credit:true,affordability:true,mandate:true}};
      const raw=JSON.stringify(evidence),time=String(Math.floor(Date.now()/1000));
      const sig=createHmac('sha256',process.env.LENDER_ASSESSMENT_WEBHOOK_SECRET).update(time+'.'+raw).digest('hex');
      await http().post('/lender-ai/assessment').set('content-type','application/json')
        .set('x-assessment-timestamp',time).set('x-assessment-signature',sig).send(raw).expect(201);
    }
    const run=(await http().post('/lender/ai/process').set(headers[0]).send({}).expect(201)).body;
    assert.ok(run.outcomes.some(x=>x.applicationId===goalApp.id&&x.result==='OFFERED'),JSON.stringify(run));
    const candidates=await db.select().from(aiSchema.applicationCandidateOffers).where(eq(aiSchema.applicationCandidateOffers.applicationId,goalApp.id));
    assert.equal(candidates.length,1);assert.equal(candidates[0].offerId,product.id);
    const current=await db.query.personalLoanApplications.findFirst({where:eq(schema.personalLoanApplications.id,goalApp.id)});
    assert.equal(current.status,'OFFERS_AVAILABLE');assert.equal(current.lenderId,null);
    await http().post('/lender/ai/process').set(headers[0]).send({}).expect(201);
    assert.equal((await db.select().from(aiSchema.applicationCandidateOffers).where(eq(aiSchema.applicationCandidateOffers.applicationId,goalApp.id))).length,1);
    const secondEvidence={eventId:'second-lender-'+goal,applicationId:goalApp.id,lenderId:orgs[1].id,offerId:otherProduct.id,
      assessmentReference:'SECOND-LENDER-ASSESSMENT',mandateReference:'SECOND-LENDER-MANDATE',
      assessedAt:new Date(Date.now()-60000).toISOString(),expiresAt:new Date(Date.now()+86400000).toISOString(),
      decision:'APPROVED',checks:{identity:true,income:true,credit:true,affordability:true,mandate:true}};
    const secondRaw=JSON.stringify(secondEvidence),secondTime=String(Math.floor(Date.now()/1000));
    const secondSig=createHmac('sha256',process.env.LENDER_ASSESSMENT_WEBHOOK_SECRET).update(secondTime+'.'+secondRaw).digest('hex');
    await http().post('/lender-ai/assessment').set('content-type','application/json').set('x-assessment-timestamp',secondTime)
      .set('x-assessment-signature',secondSig).send(secondRaw).expect(201);
    const secondRun=(await http().post('/lender/ai/process').set(headers[1]).send({}).expect(201)).body;
    assert.ok(secondRun.outcomes.some(x=>x.applicationId===goalApp.id&&x.result==='OFFERED'),JSON.stringify(secondRun));
    assert.equal((await db.select().from(aiSchema.applicationCandidateOffers).where(eq(aiSchema.applicationCandidateOffers.applicationId,goalApp.id))).length,2);
    assert.equal((await db.query.personalLoanApplications.findFirst({where:eq(schema.personalLoanApplications.id,goalApp.id)})).status,'OFFERS_AVAILABLE');
    const goalOffers='/loan-operations/competitions/'+goalApp.id+'/offers';
    for (const candidate of (await http().get(goalOffers).set(headers[2]).expect(200)).body) {
      await http().post(goalOffers+'/'+candidate.id+'/decline').set(headers[2]).send({}).expect(201);
    }
    assert.deepEqual((await http().get(goalOffers).set(headers[2]).expect(200)).body,[]);
    assert.equal((await db.query.personalLoanApplications.findFirst({where:eq(schema.personalLoanApplications.id,goalApp.id)})).status,'UNDER_REVIEW');

  }
  const settledApplication = (await http().get(applicationUrl).set(headers[2]).expect(200)).body;
  assert.equal(settledApplication.application.status,'DISBURSED');
  const fundedLoanId = settledApplication.agreement.loanId;
  const fundedBefore = (await http().get('/me/loans/'+fundedLoanId).set(headers[2]).expect(200)).body;
  const billAmount = fundedBefore.nextDue.amountCents-fundedBefore.nextDue.paidCents;
  const billRequest={amountCents:billAmount,idempotencyKey:'full-launch-rehearsal-repayment'};
  await http().post('/me/loans/'+fundedLoanId+'/repay').set(headers[2]).send(billRequest).expect(200);
  await http().post('/me/loans/'+fundedLoanId+'/repay').set(headers[2]).send(billRequest).expect(200);
  const fundedAfter=(await http().get('/me/loans/'+fundedLoanId).set(headers[2]).expect(200)).body;
  assert.equal(fundedAfter.outstandingCents,fundedBefore.outstandingCents-billAmount);
  console.log('PASS: production-mode demo account reviews and signs the agreement, receives test funding and repays its own loan once from wallet.');
  console.log('PASS: verified lender-policy automation chooses the goal-specific product, advances the first offer and safely retries without duplicates.');
 }finally{await app.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
