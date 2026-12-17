const assert = require('node:assert/strict');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');
const { readMigrationFiles } = require('drizzle-orm/migrator');
const { drizzle } = require('drizzle-orm/pglite');
const { Test } = require('@nestjs/testing');
const request = require('supertest');
const { PDFDocument, PDFName } = require('pdf-lib');
const jwtValidate = require('node:crypto');

process.env.NODE_ENV = 'test';
process.env.LENDER_AGENCY_ESIGN_ENABLED = 'true';
process.env.LENDER_AGENCY_APPROVED_TEMPLATE = JSON.stringify({version:'preview-1',terms:'These are reusable synthetic lender agency terms for staging. Each legal entity remains responsible for the roles presented in the lender-led onboarding workflow. No live transactions are authorised.',legalApprovalRef:'synthetic approval'});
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
      email:'admin@test.invalid', firstName: 'Test', lastName: 'Admin', roles: ['SUPER_ADMIN'], referralCode: 'ONBOARDADMIN',
    }).returning();
    const staff = auth((await app.get(AuthService).issueTokens(admin)).accessToken);
    const email = 'lender-onboarding@test.invalid';
    const { body: invite } = await http().post('/lender-onboarding/invitations').set(staff)
      .send({ name: 'Isolated Lender Ltd', email, registrationNumber:'2099/123456/07', ncrNumber:'NCRCP-ISOLATED', agencyOnboarding:true }).expect(check(201));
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
    const lenderPath='/lender/agency-contract';
    const adminPath='/admin/lenders/'+invite.id;
    const officePath=adminPath+'/agency-contract';
    const { body: pending } = await http().get(lenderPath).set(lender).expect(check(200));
    assert.equal(pending.planned,true);
    assert.equal(pending.id,undefined);
    assert.equal(pending.preview.version,'preview-1');
    assert.equal(pending.preview.lenderName,'Isolated Lender Ltd');
    const terms={version:'synthetic-1',
      terms:'A synthetic test agreement for the test lender and test platform. This document permits review and training only. The test lender supplies any lending decisions. No platform custody or real payments are authorised.',
      lenderAuthorityRef:'test lender authority',platformAuthorityRef:'test platform authority',
      legalApprovalRef:'test legal approval',approved:true};
    const {body:signers}=await http().get(officePath+'/signatories').set(staff).expect(check(200));
    assert.equal(signers.lender.name,'Test Lender');
    assert.ok(signers.platform.some(x=>x.id===admin.id));
    await http().get(officePath+'/signatories').set(lender).expect(check(403));
    const original=await PDFDocument.create();
    original.addPage([400,500]).drawText('Synthetic original agreement');
    const originalBytes=await original.save();
    const {legalApprovalRef,lenderAuthorityRef,platformAuthorityRef,...automaticTerms}=terms;
    const {body:sourceContract}=await http().post(officePath+'/issue').set(staff)
      .send({...automaticTerms,sourcePdfBase64:Buffer.from(originalBytes).toString('base64')}).expect(check(201));
    const {body:sourceView}=await http().get(lenderPath).set(lender).expect(check(200));
    assert.equal(sourceView.snapshot.sourcePdfBase64,undefined);
    assert.equal(sourceView.snapshot.legalApprovalRef,'LEGAL-REVIEW-'+sourceContract.id);
    assert.equal(sourceView.snapshot.lenderAuthorityRef,'LENDER-AUTH-'+sourceContract.id);
    assert.equal(sourceView.snapshot.platformAuthorityRef,'PLATFORM-AUTH-'+sourceContract.id);
    assert.equal(sourceView.snapshot.sourceSha256,jwtValidate.createHash('sha256').update(originalBytes).digest('hex'));
    const sourcePdf=await http().get(lenderPath+'/'+sourceContract.id+'/export/pdf').set(lender).buffer(true)
      .parse((res,cb)=>{const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>cb(null,Buffer.concat(chunks)));}).expect(check(200));
    assert.ok((await PDFDocument.load(sourcePdf.body)).getPageCount()>original.getPageCount());
    await http().get(lenderPath+'/'+sourceContract.id+'/export/docx').set(lender).expect(check(400));
    const {body:first}=await http().post(officePath+'/issue').set(staff).send({...terms,replaceDigest:sourceContract.digest}).expect(check(201));
    const {body:second}=await http().post(officePath+'/issue').set(staff).send({...terms,version:'synthetic-2',replaceDigest:first.digest}).expect(check(201));
    assert.notEqual(first.digest,second.digest);
    const signature='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQAAAABACAAAAADQNvZiAAAA7ElEQVR4nO3ZkQLCAABF0cfjOI7jOI7HcRzHcRzHcTwej8d9Qp9xoMdHrt9k2Gx3+8PxNJ4v19v98Xy9P9O8rN8/gegADdEBGqIDNEQHaIgO0BAdoCE6QEN0gIboAA3RARqiAzREB2iIDtAQHaAhOkBDdIAGHqAhOkBDdICG6AAN0QEaogM0RAdw4AEYogM0dIzoAA0dIzpAQ8eIDtDQMaIDNHSM6AANHSM6QEPHiA7Q0DGiAzTwAA0dIzpAQ8eIDtDQMaIDOPAADB0jOkBDx4gO0NAxogM0dIzoAA0dIzpAQ8eIDtDQMaIDNPwA0H3+YhQmS8UAAAAASUVORK5CYII=';
    const approval=(c,mark,remember=false)=>({contractId:c.id,digest:c.digest,signature,accept:true,saveProfile:remember});
    const lenderSign = (account,body,status) => http().post(lenderPath+'/sign').set(account).send(body).expect(check(status));
    await lenderSign(lender,approval(first,'Test Lender'),409);
    await http().post(officePath+'/sign').set(staff).send(approval(second,'Test Admin')).expect(check(409));
    const [outside]=await db.insert(schema.users).values({firstName:'Outside',lastName:'Lender',roles:['LENDER'],referralCode:'OUTSIDE01'}).returning();
    const outsider=auth((await app.get(AuthService).issueTokens(outside)).accessToken);
    const {body:outsideView}=await http().get(lenderPath).set(outsider).expect(check(200));
    assert.equal(outsideView.planned,false);
    await http().get(lenderPath+'/'+second.id+'/export/pdf').set(outsider).expect(check(404));
    const lu=await db.query.users.findFirst({where:(t,{eq})=>eq(t.email,email)});
    const stale=auth((await app.get(AuthService).issueTokens(lu,new Date(Date.now()-301000))).accessToken);
    await lenderSign(stale,approval(second,'Test Lender'),403);
    await http().post(lenderPath+'/preauthorize').set(lender).send(approval(second,'Test Lender',true)).expect(check(201));
    const {body:auths}=await http().get('/me/signature/authorizations').set(lender).expect(check(200));
    assert.equal(auths.length,1);
    await http().delete('/me/signature/authorizations/'+auths[0].id).set(lender).expect(check(200));
    await http().post(lenderPath+'/preauthorize').set(lender).send(approval(second,'Test Lender',true)).expect(check(201));
    const {body:applied}=await http().post(lenderPath+'/apply-authorized').set(lender)
      .send({contractId:second.id,digest:second.digest,accept:true,initials:'TL'}).expect(check(201));
    assert.equal(applied.signed,true);
    await http().post(lenderPath+'/apply-authorized').set(lender)
      .send({contractId:second.id,digest:second.digest,accept:true}).expect(check(409));
    const preview=await http().get(lenderPath+'/'+second.id+'/preview').set(lender).buffer(true)
      .parse((res,cb)=>{const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>cb(null,Buffer.concat(chunks)));}).expect(check(200));
    assert.ok((await PDFDocument.load(preview.body)).getPageCount()>0);
    const {body:signedView}=await http().get(lenderPath).set(lender).expect(check(200));
    assert.equal(signedView.canSign,false);
    assert.equal(signedView.signatures.length,1);

    await http().post('/admin/agency-contracts/'+second.id+'/request-signature').set(staff).send({}).expect(check(201));
    assert.ok(emails.some(mail=>mail.to.includes('admin@test.invalid')&&mail.text.includes('/lenders/'+invite.id+'#agency-agreement')));
    await http().post('/admin/agency-contracts/'+second.id+'/request-signature').set(staff).send({}).expect(check(409));
    await lenderSign(lender,approval(second,'Test Lender',true),201);
    await lenderSign(lender,approval(second,'Test Lender',true),201);
    const {body:done}=await http().post(officePath+'/sign').set(staff).send(approval(second,'Test Admin')).expect(check(201));
    assert.equal(done.fullySigned,true);
    const {body:state}=await http().get(lenderPath).set(lender).expect(check(200));
    const {body:profileSignature}=await http().get('/me/signature').set(lender).expect(check(200));
    assert.equal(profileSignature.signature,signature);
    const {body:staffSignature}=await http().get('/me/signature').set(staff).expect(check(200));
    assert.equal(staffSignature.signature,null);
    assert.equal(state.signatures.length,2);
    assert.equal(state.canSign,false);
    assert.equal(state.snapshot.version,'synthetic-2');
    const hashMatch=jwtValidate.createHash('sha256').update(JSON.stringify([second.id,lu.id,admin.id,Object.fromEntries(Object.entries(state.snapshot).sort(([a],[b])=>a<b?-1:a>b?1:0))])).digest('hex');
    assert.equal(hashMatch,second.digest);
    await http().post(officePath+'/issue').set(staff).send({...terms,version:'invalid',replaceDigest:second.digest}).expect(check(409));
    await http().post(adminPath+'/review').set(staff).send({status:'ACCREDITED'}).expect(check(400));
    await assert.rejects(pg.query("UPDATE lender_orgs SET accreditation_status='ACCREDITED' WHERE id=$1",[invite.id]),/agency_onboarding_no_legacy_money/);
    const binary=(res,cb)=>{const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>cb(null,Buffer.concat(chunks)));};
    const getExport=(format)=>http().get(lenderPath+'/'+second.id+'/export/'+format).set(lender).buffer(true).parse(binary).expect(check(200));
    const pdf=await getExport('pdf');
    assert.match(pdf.headers['cache-control'],/no-store/);
    assert.ok((await PDFDocument.load(pdf.body)).getPageCount()>0);
    const word=await getExport('docx');
    assert.match(word.headers['content-type'],/wordprocessingml/);
    assert.equal(word.body.readUInt32LE(),0x04034b50);
    assert.ok(word.body.includes(Buffer.from('word/media/signature0.png')));
    assert.ok(word.body.includes(Buffer.from('Test Admin')));
    assert.ok(word.body.includes(Buffer.from(second.digest)));
    assert.ok(word.body.includes(Buffer.from('Editable reference copy')));
    const rows=(await pg.query('SELECT side,mark FROM lender_agency_signatures WHERE contract_id=$1',[second.id])).rows;
    assert.equal(rows.length,2);
    const initials=(await pg.query('SELECT signer_initials FROM lender_agency_signatures WHERE contract_id=$1 AND side=$2',[second.id,'LENDER'])).rows;
    assert.equal(initials[0].signer_initials,'TL');

    const encrypted=(await pg.query('SELECT image_encrypted FROM lender_agency_signatures WHERE contract_id=$1',[second.id])).rows;
    assert.ok(encrypted.every(row=>row.image_encrypted && !row.image_encrypted.includes(signature)));
    const signedPdf=await PDFDocument.load(pdf.body);
    assert.ok(signedPdf.getPages().some(page=>page.node.Resources()?.has(PDFName.of('XObject'))));
    const stored=(await pg.query('SELECT image_encrypted FROM user_signatures WHERE user_id=$1',[lu.id])).rows;
    assert.ok(stored[0]?.image_encrypted && !stored[0].image_encrypted.includes(signature));

    await http().post('/admin/agency-contracts/'+second.id+'/withdraw').set(staff).send({reason:'Synthetic withdrawal test',confirmed:true}).expect(check(201));
    const {body:register}=await http().get('/admin/agency-contracts').set(staff).expect(check(200));
    assert.equal(register.agencyContracts.find(x=>x.id===second.id).withdrawal_reason,'Synthetic withdrawal test');
    assert.equal((await pg.query('SELECT count(*)::int AS n FROM lender_agency_signatures WHERE contract_id=$1',[second.id])).rows[0].n,2);

    console.log('PASS: invitation, isolation, stale session and versions, two-party signing, PDF/DOCX, and live-funding hold');
  } finally {
    global.fetch = originalFetch;
    if (app) await app.close();
    else await pg.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
