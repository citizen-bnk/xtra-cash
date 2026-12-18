import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {PDFDocument} from 'pdf-lib';
import {PaymentPartnerCorrespondence,documentRestriction,draftSchema} from './payment-partner-correspondence';

describe('payment partner correspondence acceptance',()=>{
 let db:PGlite,service:PaymentPartnerCorrespondence,pdf:Buffer,blobs:Map<string,Buffer>;
 const admin={id:'10000000-0000-4000-8000-000000000001',roles:['SUPER_ADMIN']} as never;
 const lender='20000000-0000-4000-8000-000000000001',other='20000000-0000-4000-8000-000000000002';
 const flexi='30000000-0000-4000-8000-000000000001',another='30000000-0000-4000-8000-000000000002';
 const otherCase='30000000-0000-4000-8000-000000000003';
 const contact1='40000000-0000-4000-8000-000000000001',contact2='40000000-0000-4000-8000-000000000002';
 const doc1='50000000-0000-4000-8000-000000000001',doc2='50000000-0000-4000-8000-000000000002';
 const foreign='50000000-0000-4000-8000-000000000003',restricted='50000000-0000-4000-8000-000000000004';
 const transport={send:jest.fn(),sent:jest.fn(),received:jest.fn(),receivedList:jest.fn()};
 const audit={log:jest.fn()};
 const statuses=async()=>JSON.stringify((await db.query("SELECT id,status FROM lender_provider_cases ORDER BY id")).rows);
 const request=(p:Record<string,unknown>={})=>draftSchema.parse({process:'ONBOARDING_INTAKE',caseId:flexi,purpose:'Review supporting documents',contactId:contact1,ccIds:[],subject:'Synthetic onboarding pack',body:'Please review the attached synthetic documents.',refs:[{kind:'ACCREDITATION',id:doc1},{kind:'ACCREDITATION',id:doc2}],...p});
 beforeAll(async()=>{
  db=new PGlite();
  await db.exec(`CREATE TABLE users(id text PRIMARY KEY,first_name text,last_name text,email text);
   CREATE TABLE lender_orgs(id text PRIMARY KEY,name text,owner_user_id text);
   CREATE TABLE service_providers(id text PRIMARY KEY,display_name text,commercial_status text,contact_name text,contact_email text,verification_checked_at date);
   CREATE TABLE lender_provider_cases(id text PRIMARY KEY,lender_id text,provider_id text,provider_reference text,status text,created_at timestamptz default now());
   CREATE TABLE partner_compliance_cases(lender_id text,inbox_address text,inbox_enabled boolean);
   CREATE TABLE accreditation_documents(id text,lender_id text,file_name text,version integer,type text,storage_key text,status text);
   CREATE TABLE lender_agreements(id text,lender_id text,original_name text,title text,version text,agreement_type text,storage_key text,status text);
   CREATE TABLE platform_agreement_acceptances(id text,lender_id text,title text,version text,agreement_type text);
   CREATE TABLE agreement_register_actions(acceptance_id text,agency_contract_id text,action text);
   CREATE TABLE lender_agency_contracts(id text PRIMARY KEY,lender_id text,snapshot jsonb,superseded_at timestamptz);
   CREATE TABLE lender_agency_signatures(contract_id text);
   INSERT INTO users(id,first_name,last_name) VALUES('${(admin as any).id}','Test','Operator');
   INSERT INTO lender_orgs VALUES('${lender}','Synthetic Lender','${(admin as any).id}'),('${other}','Other Lender','${(admin as any).id}');
   INSERT INTO service_providers VALUES('flexi','FlexiFusions','ONBOARDING','Provider tester','partner@example.test',current_date),('other','Another partner','ONBOARDING','Second tester','second@example.test',current_date);
   INSERT INTO lender_provider_cases(id,lender_id,provider_id,provider_reference,status) VALUES('${flexi}','${lender}','flexi','TEST-FLEXI','DRAFT'),('${another}','${lender}','other','TEST-OTHER','DRAFT'),('${otherCase}','${other}','flexi','OTHER-LENDER','DRAFT');
   INSERT INTO partner_compliance_cases VALUES('${lender}','synthetic@partners.xtra-cash.com',true),('${other}','other@partners.xtra-cash.com',true);
   INSERT INTO accreditation_documents VALUES('${doc1}','${lender}','Synthetic company.pdf',1,'CIPC_REGISTRATION','one','UPLOADED'),
    ('${doc2}','${lender}','Synthetic profile.pdf',3,'PROVIDER_INTAKE','two','UPLOADED'),
    ('${foreign}','${other}','Foreign company.pdf',1,'CIPC_REGISTRATION','foreign','UPLOADED'),
    ('${restricted}','${lender}','Bank confirmation.pdf',1,'BANK_CONFIRMATION','bank','UPLOADED');`);
  await db.exec(readFileSync(path.join(__dirname,'../../drizzle/0081_payment_partner_correspondence.sql'),'utf8').replaceAll('--> statement-breakpoint',''));
  await db.query('INSERT INTO payment_partner_contacts(id,case_id,name,email,verified_by) VALUES($1,$2,$3,$4,$5),($6,$7,$8,$9,$5)',[contact1,flexi,'Provider tester','partner@example.test',(admin as any).id,contact2,another,'Second tester','second@example.test']);
  const doc=await PDFDocument.create();doc.addPage().drawText('Synthetic acceptance test document. No customer data.');pdf=Buffer.from(await doc.save());
  const pool={query:(q:string,p?:any[])=>db.query(q,p),connect:async()=>({query:(q:string,p?:any[])=>db.query(q,p),release:()=>undefined})};
  blobs=new Map();
  service=new PaymentPartnerCorrespondence(pool as never,{get:async(k:string)=>blobs.get(k)!,put:async(b:Buffer)=>{const k=randomUUID();blobs.set(k,b);return k;}} as never,audit as never,{} as never,{} as never,transport as never);
 });
 beforeEach(async()=>{
  await db.exec('DELETE FROM payment_partner_messages; DELETE FROM payment_partner_threads; DELETE FROM payment_partner_document_rules; UPDATE payment_partner_contacts SET active=true;');
  blobs.set('one',pdf);blobs.set('two',pdf);
  jest.clearAllMocks();
  transport.send.mockResolvedValue({id:'60000000-0000-4000-8000-000000000001'});
  transport.sent.mockResolvedValue({message_id:'<test-message@provider.test>',last_event:'delivered'});
  transport.receivedList.mockResolvedValue({data:[],has_more:false});
  process.env.PARTNER_INBOX_ENABLED='true';process.env.PARTNER_INBOX_DOMAIN_VERIFIED='true';process.env.PARTNER_RESEND_API_KEY='test-only';
 });
 afterAll(async()=>db.close());
 it('saves and edits a draft without sending; delivers both exact attachment versions only after review',async()=>{
  const before=await statuses();
  const draft=await service.save(admin,lender,request());
  expect(transport.send).not.toHaveBeenCalled();
  const saved=await service.save(admin,lender,request({revision:draft.revision,body:'Edited message with no document contents.'}),draft.id);
  expect(saved.revision).toBe(2);expect(transport.send).not.toHaveBeenCalled();
  const review=await service.review(admin,lender,draft.id,saved.revision);
  expect(review.envelope.files.map(f=>f.version)).toEqual(['1','3']);
  expect(transport.send).not.toHaveBeenCalled();
  await service.send(admin,lender,draft.id,{revision:saved.revision,digest:review.digest,confirmed:true});
  expect(transport.send).toHaveBeenCalledTimes(1);
  const files=transport.send.mock.calls[0][2];
  expect(files).toHaveLength(2);
  for(const file of files){const bytes=Buffer.from(file.content,'base64');expect(bytes).toEqual(pdf);expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);}
  expect(await statuses()).toBe(before);
 });
 it('sends a text-only message to another case and imports a reply into its exact thread',async()=>{
  const before=await statuses();
  const draft=await service.save(admin,lender,request({caseId:another,contactId:contact2,refs:[],body:'Text-only synthetic request.'}));
  const review=await service.review(admin,lender,draft.id,1);
  await service.send(admin,lender,draft.id,{revision:1,digest:review.digest,confirmed:true});
  expect(transport.send.mock.calls[0][2]).toEqual([]);
  expect(transport.send.mock.calls[0][1].to).toBe('second@example.test');
  transport.receivedList.mockResolvedValue({data:[{id:'70000000-0000-4000-8000-000000000001',to:['synthetic@partners.xtra-cash.com']}],has_more:false});
  transport.received.mockResolvedValue({from:'second@example.test',to:['synthetic@partners.xtra-cash.com'],headers:{'In-Reply-To':'<test-message@provider.test>'},message_id:'<reply@provider.test>',subject:'Re: Synthetic request',text:'Synthetic partner reply.',attachments:[{filename:'received.pdf',size:10}]});
  expect(await service.syncReplies(admin,lender)).toEqual({imported:1});
  expect(await service.syncReplies(admin,lender)).toEqual({imported:0});
  const received=(await service.history(admin,lender)).find(m=>m.direction==='INBOUND');
  expect(received.thread_id).toBe(draft.thread_id);expect(received.case_id).toBe(another);
  const response=await service.save(admin,lender,request({caseId:another,contactId:contact2,refs:[],replyToId:received.id,body:'Our reply.'}));
  const r=await service.review(admin,lender,response.id,1);
  expect(r.envelope.replyMessageId).toBe('<reply@provider.test>');
  transport.send.mockResolvedValueOnce({id:'60000000-0000-4000-8000-000000000002'});
  await service.send(admin,lender,response.id,{revision:1,digest:r.digest,confirmed:true});
  expect(transport.send.mock.calls[1][1].replyMessageId).toBe('<reply@provider.test>');
  expect(await statuses()).toBe(before);
 });
 it('blocks cross-lender files, secure-upload documents, wrong contacts and unprivileged users',async()=>{
  await expect(service.save(admin,lender,request({refs:[{kind:'ACCREDITATION',id:foreign}]}))).rejects.toThrow('does not belong');
  await expect(service.save(admin,lender,request({refs:[{kind:'ACCREDITATION',id:restricted}]}))).rejects.toThrow('secure upload');
  await expect(service.save(admin,lender,request({contactId:contact2}))).rejects.toThrow('verified contacts');
  await expect(service.save({id:'lender',roles:['LENDER']} as never,lender,request())).rejects.toThrow('Administrator');
  expect(transport.send).not.toHaveBeenCalled();
  expect((await service.history(admin,lender))).toHaveLength(0);
 });
 it('prevents duplicate sends, including simultaneous requests and later retries',async()=>{
  const draft=await service.save(admin,lender,request());
  const review=await service.review(admin,lender,draft.id,1);
  const input={revision:1,digest:review.digest,confirmed:true as const};
  await Promise.all([service.send(admin,lender,draft.id,input),service.send(admin,lender,draft.id,input)]);
  await service.send(admin,lender,draft.id,input);
  expect(transport.send).toHaveBeenCalledTimes(1);
 });
 it('categorises files under the correct lender, partner and process without changing onboarding status',async()=>{
  const before=await statuses();
  await service.assignDocuments(admin,lender,{caseId:flexi,process:'AGENCY',refs:[{kind:'ACCREDITATION',id:doc1}]});
  const file=(await service.catalog(admin,lender)).find(d=>d.id===doc1) as any;
  expect(file.processes).toEqual([expect.objectContaining({case_id:flexi,process_key:'AGENCY',partner_name:'FlexiFusions'})]);
  await expect(service.assignDocuments(admin,lender,{caseId:flexi,process:'KYC',refs:[{kind:'ACCREDITATION',id:foreign}]})).rejects.toThrow('belonging');
  await expect(service.assignDocuments(admin,lender,{caseId:otherCase,process:'KYC',refs:[{kind:'ACCREDITATION',id:doc1}]})).rejects.toThrow('belong');
  expect(await statuses()).toBe(before);expect(transport.send).not.toHaveBeenCalled();
 });
 it('invalidates review when a recipient or file changes; records bounce status without resending',async()=>{
  const draft=await service.save(admin,lender,request());
  const review=await service.review(admin,lender,draft.id,1);
  const alt=await PDFDocument.create();alt.addPage();blobs.set('one',Buffer.from(await alt.save()));
  await expect(service.send(admin,lender,draft.id,{revision:1,digest:review.digest,confirmed:true})).rejects.toThrow('changed');
  expect(transport.send).not.toHaveBeenCalled();
  blobs.set('one',pdf);
  await service.send(admin,lender,draft.id,{revision:1,digest:review.digest,confirmed:true});
  await service.deliveryEvent({type:'email.bounced',created_at:new Date().toISOString(),data:{email_id:'60000000-0000-4000-8000-000000000001'}});
  expect((await service.message(admin,lender,draft.id)).status).toBe('BOUNCED');
  expect(transport.send).toHaveBeenCalledTimes(1);
 });
 it('excludes withdrawn agency agreements and never downgrades delivered mail to sent',async()=>{
  const agreement='70000000-0000-4000-8000-000000000001';
  await db.query('INSERT INTO lender_agency_contracts(id,lender_id,snapshot) VALUES($1,$2,$3::jsonb)',[agreement,lender,JSON.stringify({version:'1'})]);
  await db.query('INSERT INTO lender_agency_signatures(contract_id) VALUES($1),($1)',[agreement]);
  await db.query("INSERT INTO agreement_register_actions(agency_contract_id,action) VALUES($1,'WITHDRAW')",[agreement]);
  expect((await service.catalog(admin,lender)).find(d=>d.id===agreement)?.restricted).toContain('withdrawn');
  const draft=await service.save(admin,lender,request());const r=await service.review(admin,lender,draft.id,1);
  await service.send(admin,lender,draft.id,{revision:1,digest:r.digest,confirmed:true});
  transport.sent.mockResolvedValueOnce({last_event:'sent'});await service.syncSent(admin,lender,draft.id);
  expect((await service.message(admin,lender,draft.id)).status).toBe('DELIVERED');
 });
});
