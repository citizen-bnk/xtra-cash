// Staff, employer and payroll flows run only against an isolated in-memory PostgreSQL database.
require('reflect-metadata');
const assert=require('node:assert/strict'),path=require('node:path');
const {PGlite}=require('@electric-sql/pglite'),{drizzle}=require('drizzle-orm/pglite'),{readMigrationFiles}=require('drizzle-orm/migrator');
const {Test}=require('@nestjs/testing'),request=require('supertest'),{eq}=require('drizzle-orm');
process.env.JWT_SECRET='isolated-payday-test-secret-more-than-32';process.env.RATE_LIMIT_PER_MIN='100000';
const schema=require('../dist/db/schema'),{AppModule}=require('../dist/app.module'),{configureApp}=require('../dist/setup'),{AuthService}=require('../dist/auth/auth.service');
(async()=>{const pg=new PGlite(),db=drizzle(pg,{schema});
// Some deployed migrations contain multiple SQL commands in a single segment.
for(const migration of readMigrationFiles({migrationsFolder:path.join(__dirname,'../drizzle')}))
  for(const statement of migration.sql) await pg.exec(statement);
const module=await Test.createTestingModule({imports:[AppModule]}).overrideProvider('DB_BUNDLE').useValue({db,pool:{query:(...args)=>pg.query(...args),end:()=>pg.close()}}).compile();
const app=module.createNestApplication({logger:false});configureApp(app);await app.init();const http=()=>request(app.getHttpServer());
try{
 const rows=await db.insert(schema.users).values([['SUPER_ADMIN','AdminA'],['SUPER_ADMIN','AdminB'],['SALES_REP','RepA'],['SALES_REP','RepB'],['CONSUMER','Consumer']].map(([role,name],i)=>({email:`${name}@test.invalid`,firstName:name,lastName:'Test',roles:[role],referralCode:`PDTEST${i}`}))).returning();
 const headers=await Promise.all(rows.map(async u=>({Authorization:`Bearer ${(await app.get(AuthService).issueTokens(u)).accessToken}`})));const [A,B,R,S,C]=headers;
 const enquiry={businessName:'Test Employer',contactName:'Test Contact',contactEmail:'contact@test.invalid',interest:'PAYROLL',consent:true,source:'linkedin',campaign:'back_to_routine'};
 await http().post('/payday/enquiries').send({...enquiry,consent:false}).expect(400);
 await http().post('/payday/enquiries').send({...enquiry,source:'<script>'}).expect(400);
 await http().post('/payday/enquiries').send(enquiry).expect(202);
 await http().get('/payday/enquiries').expect(401);
 await http().get('/payday/enquiries').set(C).expect(403);
 const enquiries=(await http().get('/payday/enquiries').set(A).expect(200)).body;
 assert.equal(enquiries[0].businessName,enquiry.businessName);
 assert.equal(enquiries[0].source,enquiry.source);
 assert.equal(enquiries[0].campaign,enquiry.campaign);
 for(const u of rows.slice(2,4))await db.insert(schema.paydayEmployees).values({userId:u.id,employeeNumber:u.firstName,territory:'Sandton',startDate:'2026-11-01',employmentReference:'test-contract'});
 await http().get('/payday/employers').expect(401);await http().get('/payday/employers').set(C).expect(403);await http().get('/payday/employees').set(R).expect(403);
 const course=(await http().post('/payday/training').set(A).send({title:'Field conduct',content:'Never promise credit approval. Protect employee information.',required:true}).expect(201)).body;
 await http().post(`/payday/employees/${rows[2].id}`).set(A).send({status:'ACTIVE',territory:'Sandton',employmentReference:'test-contract',basicCents:550000,weeklyHours:40}).expect(400);
 for(const H of [R,S]){await http().post('/payday/me/onboarding').set(H).send({acknowledged:true}).expect(200);await http().post(`/payday/training/${course.id}/complete`).set(H).send({revision:1,acknowledged:true}).expect(200);}
 for(const u of rows.slice(2,4))await http().post(`/payday/employees/${u.id}`).set(A).send({status:'ACTIVE',territory:'Sandton',employmentReference:'test-contract',basicCents:550000,weeklyHours:40}).expect(200);
 const lenderInvite=(await http().post('/lender-onboarding/invitations').set(R).send({name:'Field Lender',email:'field-lender@test.invalid'}).expect(201)).body;
 const track=(await http().get('/lender-onboarding/invitations').set(R).expect(200)).body[0];
 assert.equal(track.lender_id,lenderInvite.id);
 assert.equal(track.email_status,'QUEUED');
 assert.equal((await http().get('/lender-onboarding/invitations').set(S).expect(200)).body.length,0);
 await http().post('/lender-onboarding/invitations').set(C).send({name:'Consumer invite',email:'other@test.invalid'}).expect(403);
 const {lenderInviteToken}=require('../dist/lender/onboarding-token');
 const token=lenderInviteToken(track.id);
 await http().post('/lender-onboarding/open').send({token:token.slice(0,-1)+(token.endsWith('A')?'B':'A')}).expect(404);
 assert.equal((await http().post('/lender-onboarding/open').send({token}).expect(201)).body.name,'Field Lender');
 await http().post('/lender-onboarding/invitations').set(B).send({name:'Duplicate',email:'field-lender@test.invalid'}).expect(409);
 await http().post('/lender-onboarding/organisations/'+lenderInvite.id+'/message').set(R).send({message:'Please upload proof.'}).expect(403);
 await http().post('/lender-onboarding/organisations/'+lenderInvite.id+'/message').set(A).send({message:'Please upload proof.'}).expect(201);
 await http().post('/lender-onboarding/open').send({token}).expect(404);
 const current=(await http().get('/lender-onboarding/invitations').set(A).expect(200)).body.find(x=>x.lender_id===lenderInvite.id&&!x.revoked_at);
 const claim={token:lenderInviteToken(current.id),firstName:'Field',lastName:'Lender',password:'A-unique-demo-password',consent:true};
 await http().post('/lender-onboarding/claim').send({...claim,consent:false}).expect(400);
 await http().post('/lender-onboarding/claim').send(claim).expect(201);
 await http().post('/lender-onboarding/claim').send(claim).expect(404);
 const account=await db.query.users.findFirst({where:eq(schema.users.email,'field-lender@test.invalid')});
 const lend={Authorization:'Bearer '+(await app.get(AuthService).issueTokens(account)).accessToken};
 await http().put('/lender/org').set(lend).send({name:'Field Lender',contactEmail:'field-lender@test.invalid',contactPhone:'0821234567',ncrNumber:'NCRCP9999'}).expect(200);
 await http().post('/admin/lenders/'+lenderInvite.id+'/review').set(A).send({status:'ACCREDITED'}).expect(400);
 const {REQUIRED_DOCUMENTS}=require('@xtra/shared');
 for (const type of REQUIRED_DOCUMENTS) {
   const doc=(await http().post('/lender-onboarding/organisations/'+lenderInvite.id+'/documents').set(B)
     .field('type',type).attach('file',Buffer.from('%PDF-1.4\nSample fixture'),'test.pdf').expect(201)).body;
   await http().post('/admin/lenders/'+lenderInvite.id+'/documents/'+doc.id).set(B).send({status:'ACCEPTED'}).expect(200);
 }
 await http().post('/lender-onboarding/organisations/'+lenderInvite.id+'/submit').set(R).expect(403);
 await http().post('/lender-onboarding/organisations/'+lenderInvite.id+'/submit').set(B).expect(201);
 await http().post('/admin/lenders/'+lenderInvite.id+'/review').set(A).send({status:'UNDER_REVIEW'}).expect(200);
 await http().post('/admin/lenders/'+lenderInvite.id+'/review').set(B).send({status:'ACCREDITED'}).expect(200);
 await http().post('/lender-onboarding/organisations/'+lenderInvite.id+'/message').set(B).send({message:'Please upload your current letter.'}).expect(201);
 const activity=(await pg.query('SELECT cta,path,title FROM activity_notifications WHERE user_id=$1',[account.id])).rows;
 for(const title of ['Your lender account is ready','Lender application submitted','Lender application under review','Lender accreditation approved','Action requested on your lender profile'])
   assert(activity.some(row=>row.title===title && row.path==='/lender/accreditation'));
 const {ActivityNotifications,notificationUrl}=require('../dist/personal-loans/activity-notifications');
 assert.match(notificationUrl('/lender-invite/'+current.id),/\/lender-invite#invite=/);
 const previousFetch=global.fetch;
 let sent=0;
 process.env.RESEND_API_KEY='test-resend-not-real';
 process.env.NOTIFICATION_FROM_EMAIL='XTRA-CASH <sender@test.invalid>';
 try {
   global.fetch=async (url,params)=>{
     assert.equal(url,'https://api.resend.com/emails');
     assert.match(params.headers['Idempotency-Key'],/^xtra-notification\//);
     const data=JSON.parse(params.body);
     assert.deepEqual(data.to,['field-lender@test.invalid']);
     assert.match(data.html,/XTRA-CASH/);
     assert.match(data.text,/https:\/\/.*\/lender\/accreditation/);
     return Response.json({id:'test-provider-'+(++sent)});
   };
   await app.get(ActivityNotifications).process(20);
   assert.equal(sent,5);
 } finally {
   global.fetch=previousFetch;
   delete process.env.RESEND_API_KEY; delete process.env.NOTIFICATION_FROM_EMAIL;
 }
 console.log('PASS: lender invitations, staff attribution, single-use registration, documents, review and email queue');
 const payload={clientKey:'lead-once',legalName:'Test Employer',registrationNumber:'2026/123456/07',contactName:'Payroll Test',contactChannel:'payroll@test.invalid',address:'Sandton',headcount:200,permissionReference:'in-person permission recorded',nextAction:'HR meeting',followUpAt:'2026-11-05T07:00:00.000Z'};
 const lead=(await http().post('/payday/employers').set(R).send(payload).expect(201)).body;
 // A link can be created before the lead exists. The bearer is never returned in staff listings.
 const invite=(await http().post('/payday/intake/links').set(R).send({business:'Intake test',questions:['legalName','headcount']}).expect(201)).body;
 const answersPath='/payday/intake/submit';
 await http().post('/payday/intake/open').send({token:'x'.repeat(43)}).expect(404);
 assert.deepEqual((await http().post('/payday/intake/open').send({token:invite.token}).expect(200)).body,
   {submitted:false,questions:['legalName','headcount']});
 await http().post(answersPath).send({token:invite.token,consent:false,answers:{legalName:'Intake example'}}).expect(400);
 await http().post(answersPath).send({token:invite.token,consent:true,answers:{headcount:'about 20'}}).expect(400);
 await http().post(answersPath).send({token:invite.token,consent:true,answers:{address:'Unrequested field'}}).expect(400);
 const response={token:invite.token,consent:true,answers:{legalName:'Intake example',headcount:'20'}};
 await http().post(answersPath).send(response).expect(200);
 await http().post(answersPath).send({...response,answers:{headcount:'900'}}).expect(200);
 const owned=(await http().get('/payday/intake/links').set(R).expect(200)).body;
 assert.deepEqual(owned[0].answers,response.answers);
 assert.equal(JSON.stringify(owned).includes(invite.token),false);
 assert.deepEqual((await http().get('/payday/intake/links').set(S).expect(200)).body,[]);
 await http().post('/payday/intake/links').set(S).send({business:'Another employer',questions:['address'],employerId:lead.id}).expect(404);
 await http().post('/payday/employers').set(S).send({...payload,clientKey:'wrong-owner',registrationNumber:'2026119021',intakeId:invite.id}).expect(403);
 const converted=(await http().post('/payday/employers').set(R).send({...payload,clientKey:'convert-intake',registrationNumber:'2026119021',intakeId:invite.id}).expect(201)).body;
 assert.equal((await http().get('/payday/intake/links').set(R).expect(200)).body[0].employer_id,converted.id);
 const revoked=(await http().post('/payday/intake/links').set(R).send({business:'Expiry test',questions:['address']}).expect(201)).body;
 await http().post(`/payday/intake/links/${revoked.id}/revoke`).set(S).expect(404);
 await http().post(`/payday/intake/links/${revoked.id}/revoke`).set(R).expect(201);
 await http().post('/payday/intake/open').send({token:revoked.token}).expect(404);
 const expired=(await http().post('/payday/intake/links').set(R).send({business:'Expired invitation',questions:['address']}).expect(201)).body;
 await pg.query("UPDATE payday_intake_links SET expires_at=now()-interval '1 second' WHERE id=$1",[expired.id]);
 await http().post('/payday/intake/open').send({token:expired.token}).expect(404);
 assert.equal((await http().get('/payday/employers?due=1').set(R).expect(200)).body.total,2);

 const originalFetch=global.fetch;
 try {
   global.fetch=async (url,init)=>{
     assert.equal(init.headers.authorization,'Bearer provider-test-key');
     if (url==='https://api.fireflies.ai/graphql') {
       assert.equal(JSON.parse(init.body).variables.id,'fireflies-test');
       return Response.json({data:{transcript:{sentences:[{speaker_name:'Representative',text:'We have 20 staff.'}]}}});
     }
     assert.equal(url,'https://api.otter.ai/v1/conversations/otter-test?include=transcript');
     return Response.json({data:{relationships:{transcript:{content:'Representative: We use an external payroll bureau.'}}}});
   };
   const importPath='/payday/lead-assistant/import';
   const fireflies={provider:'fireflies',transcriptId:'fireflies-test',apiKey:'provider-test-key',consent:true};
   await http().post(importPath).set(R).send({...fireflies,consent:false}).expect(400);
   const evidence=(await http().post(importPath).set(R).send(fireflies).expect(201)).body;
   assert.equal(evidence.transcript,'Representative: We have 20 staff.');
   assert.equal((await http().post(importPath).set(R).send(fireflies).expect(201)).body.id,evidence.id);
   const otter=(await http().post(importPath).set(R).send({...fireflies,provider:'otter',transcriptId:'otter-test'}).expect(201)).body;
   assert.match(otter.transcript,/payroll bureau/);
   const recorded=(await http().post('/payday/employers').set(R).send({...payload,clientKey:'meeting-linked',registrationNumber:'2026119022',meetingId:evidence.id}).expect(201)).body;
   const stored=(await http().get(`/payday/lead-assistant/employers/${recorded.id}/meetings`).set(A).expect(200)).body;
   assert.equal(stored[0].source,'fireflies');
   assert.equal(JSON.stringify(stored).includes(fireflies.apiKey),false);
   await http().get(`/payday/lead-assistant/meetings/${evidence.id}/audio`).set(R).expect(403);
 } finally { global.fetch=originalFetch; }
 assert.equal((await http().post('/payday/employers').set(R).send(payload).expect(201)).body.id,lead.id);
 await http().post('/payday/employers').set(R).send({...payload,legalName:'changed'}).expect(409);
 await http().post('/payday/employers').set(S).send({...payload,clientKey:'duplicate'}).expect(409);
 assert.equal((await http().get('/payday/employers').set(S).expect(200)).body.total,0);await http().get(`/payday/employers/${lead.id}`).set(S).expect(404);
 await http().post(`/payday/employers/${lead.id}`).set(R).send({version:1,stage:'ACTIVE',nextAction:'Go live',followUpAt:payload.followUpAt}).expect(403);
 const visit={clientKey:'visit-once',employerId:lead.id,outcome:'MEETING',notes:'HR met',nextAction:'Send proposal',followUpAt:payload.followUpAt};
 const v=(await http().post('/payday/visits').set(R).send(visit).expect(201)).body;assert.equal((await http().post('/payday/visits').set(R).send(visit).expect(201)).body.id,v.id);
 await http().post(`/payday/employers/${lead.id}`).set(A).send({version:1,stage:'SIGNED',nextAction:'Payroll',followUpAt:payload.followUpAt}).expect(409);
 await http().post(`/payday/employers/${lead.id}`).set(A).send({version:2,stage:'ACTIVE',nextAction:'Reconcile',followUpAt:payload.followUpAt,agreementReference:'signed-employer',lenderReference:'signed-lender',payrollReference:'payroll-test'}).expect(200);
 const [lender]=await db.insert(schema.lenderOrgs).values({ownerUserId:rows[0].id,name:'Test Lender',contactEmail:'l@test.invalid',contactPhone:'0820000000',accreditationStatus:'ACCREDITED'}).returning();
 const receipt={kind:'RECEIPT',amountCents:300000,reference:'BANK-PD-1',evidence:'Cleared earned platform acquisition fee excluding VAT; not principal',lenderId:lender.id,settledAt:'2026-10-31T12:00:00.000Z',earnedPlatformRevenue:true};
 await http().post(`/payday/employers/${lead.id}/entries`).set(R).send(receipt).expect(403);
 const entry=(await http().post(`/payday/employers/${lead.id}/entries`).set(A).send(receipt).expect(201)).body;
 await http().post(`/payday/employers/${lead.id}/entries`).set(A).send(receipt).expect(409);
 await http().post(`/payday/employers/${lead.id}/qualify`).set(B).expect(400);await http().post(`/payday/entries/${entry.id}/decision`).set(A).send({approve:true}).expect(403);
 await http().post(`/payday/entries/${entry.id}/decision`).set(B).send({approve:true}).expect(200);
 const detail=(await http().get(`/payday/employers/${lead.id}`).set(B).expect(200)).body;assert.equal(detail.recovery.contributionCents,240000);assert.equal(detail.recovery.ready,true);
 assert.deepEqual((await http().get(`/payday/employers/${lead.id}`).set(R).expect(200)).body.entries,[]);
 await http().post(`/payday/employers/${lead.id}/qualify`).set(A).expect(403);
 const award=(await http().post(`/payday/employers/${lead.id}/qualify`).set(B).expect(200)).body;assert.equal(award.amountCents,200000);await http().post(`/payday/employers/${lead.id}/qualify`).set(B).expect(409);
 // A reversal cannot erase already earned wages. Pay remains owed, and exposure is reported.
 await http().post(`/payday/entries/${entry.id}/reverse`).set(A).send({reference:'BANK-REFUND-1',evidence:'fee refunded',settledAt:receipt.settledAt}).expect(201);
 assert.equal((await http().get(`/payday/employers/${lead.id}`).set(B).expect(200)).body.recovery.exposureCents,300000);
 const pay={userId:rows[2].id,period:'2026-11',basicCents:550000,otherCents:0,deductions:[{label:'External payroll withholding',cents:10000}],awardIds:[award.id],payrollEvidence:'Verified external payroll calculation'};
 await db.update(schema.users).set({roles:['ADMIN']}).where(eq(schema.users.id,rows[0].id)); // A finance operator need not be a second super-admin.
 const statement=(await http().post('/payday/statements').set(A).send(pay).expect(201)).body;assert.equal(statement.netCents,740000);assert.equal((await http().get('/payday/statements').set(R).expect(200)).body.length,0);
 await http().post('/payday/statements').set(A).send({...pay,period:'2026-12'}).expect(409);
 await http().post(`/payday/statements/${statement.id}/publish`).set(A).expect(403);await http().post(`/payday/statements/${statement.id}/publish`).set(B).expect(200);
 assert.equal((await http().get('/payday/statements').set(R).expect(200)).body.length,1);assert.equal((await http().get('/payday/statements').set(S).expect(200)).body.length,0);
 await http().post(`/payday/statements/${statement.id}/pay`).set(B).send({reference:'PAY-001'}).expect(403);await http().post(`/payday/statements/${statement.id}/pay`).set(A).send({reference:'PAY-001'}).expect(200);await http().post(`/payday/statements/${statement.id}/pay`).set(A).send({reference:'PAY-002'}).expect(403);
 assert((await db.select().from(schema.paydayAwards).where(eq(schema.paydayAwards.id,award.id)))[0].paidAt);
 const issued=(await http().post('/payday/kit').set(A).send({userId:rows[2].id,item:'Branded polo',quantity:2}).expect(201)).body;await http().post(`/payday/kit/${issued.id}/acknowledge`).set(S).expect(404);await http().post(`/payday/kit/${issued.id}/acknowledge`).set(R).expect(200);
 await http().post(`/payday/employees/${rows[2].id}`).set(B).send({status:'INACTIVE',territory:'Sandton',employmentReference:'test-contract',basicCents:550000,weeklyHours:40}).expect(200);
 await http().post('/payday/employers').set(R).send({...payload,clientKey:'inactive',registrationNumber:'2026111107'}).expect(403);
 assert.equal((await http().get('/payday/statements').set(R).expect(200)).body[0].status,'PAID');
 // New employees must change the administrator-supplied initial password.
 const provision=(await http().post('/payday/employees').set(B).send({email:'newstaff@test.invalid',firstName:'New',lastName:'Staff',phone:'0821230001',initialPassword:'Initial-Password-123',employeeNumber:'PDNEW',territory:'Sandton',startDate:'2026-11-01',employmentReference:'signed contract'}).expect(201)).body;
 const [newUser]=await db.select().from(schema.users).where(eq(schema.users.id,provision.userId));const N={Authorization:`Bearer ${(await app.get(AuthService).issueTokens(newUser)).accessToken}`};
 await http().post('/payday/me/password').set(N).send({currentPassword:'wrong',newPassword:'Replacement-Password-123'}).expect(400);await http().post('/payday/me/password').set(N).send({currentPassword:'Initial-Password-123',newPassword:'Replacement-Password-123'}).expect(200);
 assert.equal((await db.select().from(schema.paydayEmployees).where(eq(schema.paydayEmployees.userId,provision.userId)))[0].passwordChangeRequired,false);
 console.log('PASS: Payday migrations, staff provisioning, onboarding/training gates, role/owner isolation, offline idempotency, stale edits, verified lender revenue, immutable earned commission, reversals, two-person payroll approval/payment, statement privacy and kit ownership.');
}finally{await app.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
