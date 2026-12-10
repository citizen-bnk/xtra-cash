import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { BadRequestException, Controller, Get, Header, HttpCode, Injectable, NotFoundException, Param, Post, Req, ServiceUnavailableException, StreamableFile, UnauthorizedException, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { CurrentUser, Public, Roles, type AuthUser } from '../common/auth';
import { InjectDb } from '../common/db.module';
import type { Db } from '../db/client';
import { lenderOrgs, personalLoanApplications, storedFiles } from '../db/schema';
import { AuditService } from '../common/audit.service';

const limit=4*1024*1024;
const signatures:Record<string,string>={
 'application/pdf':'255044462d','image/jpeg':'ffd8ff','image/png':'89504e470d0a1a0a',
};
const attachmentList=z.object({data:z.array(z.object({id:z.uuid(),filename:z.string().max(400),size:z.number().nonnegative(),
 content_type:z.string(),content_disposition:z.string().nullish(),download_url:z.url()}))});
const emailEvent=z.object({type:z.literal('email.received'),data:z.object({email_id:z.uuid(),to:z.array(z.string()),subject:z.string()})});

function verify(raw:Buffer|undefined,headers:Record<string,unknown>,secret:string){
 const id=headers['svix-id'],timestamp=headers['svix-timestamp'],signature=headers['svix-signature'];
 if(!Buffer.isBuffer(raw)||typeof id!=='string'||typeof timestamp!=='string'||typeof signature!=='string'||
    !/^\d{10}$/.test(timestamp)||Math.abs(Date.now()/1000-Number(timestamp))>300)throw new UnauthorizedException();
 const key=Buffer.from(secret.replace(/^whsec_/,''),'base64');
 if(!secret.startsWith('whsec_')||key.length<16)throw new ServiceUnavailableException('Proof inbox awaits configuration.');
 const expected=createHmac('sha256',key).update(id+'.'+timestamp+'.').update(raw).digest();
 if(!signature.split(' ').some(value=>{
   if(!value.startsWith('v1,'))return false;
   const mac=Buffer.from(value.slice(3),'base64');
   return mac.length===expected.length&&timingSafeEqual(mac,expected);
 }))throw new UnauthorizedException();
}

@Injectable()
export class DisbursementProofService {
 constructor(@InjectDb() private db:Db,private audit:AuditService){}
 async requireAccess(actor: AuthUser, id: string) {
   if (actor.roles.some(role => role === 'ADMIN' || role === 'SUPER_ADMIN')) return;
   const [match] = await this.db.select({ id: personalLoanApplications.id }).from(personalLoanApplications)
     .innerJoin(lenderOrgs, eq(lenderOrgs.id, personalLoanApplications.lenderId))
     .where(and(eq(personalLoanApplications.id, id), eq(lenderOrgs.ownerUserId, actor.id),
       eq(lenderOrgs.accreditationStatus, 'ACCREDITED')));
   if (!actor.roles.includes('LENDER') || !match) throw new NotFoundException();
 }
 async list(id:string){
   const {rows}=await this.db.execute(sql`SELECT id,name,source,created_at FROM disbursement_proofs WHERE application_id=${id} ORDER BY created_at DESC LIMIT 50`);
   const inbox=process.env.DISBURSEMENT_PROOF_WEBHOOK_SECRET&&process.env.DISBURSEMENT_PROOF_RESEND_KEY
     ? process.env.DISBURSEMENT_PROOF_INBOX?.trim() : undefined;
   return {proofs:rows,inbox:inbox||null};
 }
 async save(id:string,bytes:Buffer,name:string,mime:string,source:'UPLOAD'|'EMAIL',sourceId:string,actor?:AuthUser){
   if(!Object.hasOwn(signatures,mime)||!bytes.length||bytes.length>limit||!bytes.toString('hex',0,8).startsWith(signatures[mime]!))
     throw new BadRequestException('Upload a valid PDF, JPEG or PNG up to 4 MB.');
   const documentId=randomUUID(), key=randomUUID(), display=name.replace(/[\x00-\x1f\x7f/\\]/g,'_').slice(0,200)||'payment-proof';
   return this.db.transaction(async tx=>{
     const [app]=await tx.select({id:personalLoanApplications.id}).from(personalLoanApplications).where(eq(personalLoanApplications.id,id));
     if(!app)throw new NotFoundException('Application unavailable.');
     await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${'proof:'+sourceId},0))`);
     const old=await tx.execute(sql`SELECT id FROM disbursement_proofs WHERE source_id=${sourceId}`);
     if(old.rows.length)return {id:old.rows[0]!.id};
     await tx.insert(storedFiles).values({key,originalName:display,sizeBytes:bytes.length,content:bytes});
     await tx.execute(sql`INSERT INTO disbursement_proofs(id,application_id,storage_key,name,source,source_id,uploaded_by)
       VALUES(${documentId},${id},${key},${display},${source},${sourceId},${actor?.id??null})`);
     if(actor)await this.audit.log(actor,'loan.disbursement_proof_uploaded','personal_loan_application',id,{proofId:documentId},tx);
     return {id:documentId};
   });
 }
 async file(applicationId:string,id:string){
   if(!z.uuid().safeParse(id).success)throw new NotFoundException();
   const {rows:[file]}=await this.db.execute<{name:string;content:Buffer}>(sql`SELECT p.name,f.content FROM disbursement_proofs p
     JOIN stored_files f ON f.key=p.storage_key WHERE p.id=${id} AND p.application_id=${applicationId}`);
   if(!file)throw new NotFoundException();
   return new StreamableFile(Buffer.from(file.content),{type:'application/octet-stream',disposition:`attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`});
 }
 async receive(raw:Buffer|undefined,headers:Record<string,unknown>,payload:unknown){
   const inbox=process.env.DISBURSEMENT_PROOF_INBOX?.trim().toLowerCase(),secret=process.env.DISBURSEMENT_PROOF_WEBHOOK_SECRET;
   const key=process.env.DISBURSEMENT_PROOF_RESEND_KEY;
   if(!inbox||!secret||!key)throw new ServiceUnavailableException('Proof inbox awaits configuration.');
   verify(raw,headers,secret);
   const event=emailEvent.safeParse(payload);
   if(!event.success||!event.data.data.to.some(value=>value.trim().toLowerCase()===inbox))return {attached:0};
   const {email_id,subject}=event.data.data;
   const refs=[...new Set(subject.toUpperCase().match(/\bXC[A-F0-9]{16}\b/g))];
   if(refs.length!==1)return {attached:0,reason:'ONE_APPLICATION_REFERENCE_REQUIRED'};
   const match=await this.db.execute<{application_id:string}>(sql`SELECT application_id FROM personal_agreements
     WHERE terms->>'depositReference'=${refs[0]} LIMIT 2`);
   if(match.rows.length!==1)return {attached:0,reason:'APPLICATION_REFERENCE_UNMATCHED'};
   const response=await fetch(`https://api.resend.com/emails/receiving/${email_id}/attachments`,{
     headers:{authorization:'Bearer '+key},redirect:'error',signal:AbortSignal.timeout(8000)});
   if(!response.ok)throw new ServiceUnavailableException('Attachment listing unavailable.');
   const result=attachmentList.parse(await response.json());
   let attached=0;
   for(const item of result.data.filter(item=>Object.hasOwn(signatures,item.content_type)&&item.size<=limit&&item.content_disposition!=='inline').slice(0,3)){
     const sourceId='resend:'+email_id+':'+item.id;
     const previous=await this.db.execute(sql`SELECT 1 FROM disbursement_proofs WHERE source_id=${sourceId}`);
     if(previous.rows.length)continue;
     const url=new URL(item.download_url);
     if(url.origin!=='https://cdn.resend.app'||url.username||url.password)continue;
     const download=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(10000)});
     if(!download.ok||!download.body)throw new ServiceUnavailableException('Proof attachment unavailable.');
     const reader=download.body.getReader(), chunks:Buffer[]=[];
     let length=0;
     for(;;){
       const part=await reader.read();
       if(part.done)break;
       length+=part.value.length;
       if(length>limit){await reader.cancel();break;}
       chunks.push(Buffer.from(part.value));
     }
     if(length>limit)continue;
     try{
       await this.save(match.rows[0]!.application_id,Buffer.concat(chunks),item.filename,item.content_type,'EMAIL',sourceId);
       attached++;
     }catch(e){if(!(e instanceof BadRequestException))throw e;}
   }
   return {attached};
 }
}

@Controller('disbursement-proof')
@Roles('ADMIN','SUPER_ADMIN','LENDER')
export class DisbursementProofController{
 constructor(private service:DisbursementProofService){}
 @Get(':application') @Header('Cache-Control','private,no-store')
 async list(@CurrentUser() actor:AuthUser,@Param('application') id:string){await this.service.requireAccess(actor,id);return this.service.list(id);}
 @Post(':application') @UseInterceptors(FileInterceptor('file',{limits:{fileSize:limit}}))
 async upload(@CurrentUser() actor:AuthUser,@Param('application') id:string,@UploadedFile() file:Express.Multer.File){
   await this.service.requireAccess(actor,id);
   if(!file)throw new BadRequestException('Select a proof of payment file.');
   return this.service.save(id,file.buffer,file.originalname,file.mimetype,'UPLOAD',
     'upload:'+id+':'+createHash('sha256').update(file.buffer).digest('hex'),actor);
 }
 @Get(':application/:id') @Header('Cache-Control','private,no-store') @Header('X-Content-Type-Options','nosniff')
 async file(@CurrentUser() actor:AuthUser,@Param('application') application:string,@Param('id') id:string){await this.service.requireAccess(actor,application);return this.service.file(application,id);}
 @Public() @Post('inbound/email') @HttpCode(200)
 receive(@Req() request:{rawBody?:Buffer;headers:Record<string,unknown>;body:unknown}){
   return this.service.receive(request.rawBody,request.headers,request.body);
 }
}
