import { BadRequestException, Controller, ForbiddenException, Get, Header, Injectable, NotFoundException, Param, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { createHash, randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import sharp from 'sharp';
import { CurrentUser, Roles, type AuthUser } from '../common/auth';
import { InjectDb } from '../common/db.module';
import { AuditService } from '../common/audit.service';
import type { Db } from '../db/client';
import { lenderOrgs } from '../db/schema';

@Injectable()
export class LenderLogos {
 constructor(@InjectDb() private db:Db, private audit:AuditService) {}
 private async lender(actor:AuthUser, id?:string) {
  if(actor.supportSessionId) throw new ForbiddenException('Support sessions cannot manage branding.');
  if(id && !actor.roles.some(r=>r==='ADMIN'||r==='SUPER_ADMIN')) throw new ForbiddenException();
  const [org]=await this.db.select().from(lenderOrgs).where(id?eq(lenderOrgs.id,id):eq(lenderOrgs.ownerUserId,actor.id));
  if(!org) throw new NotFoundException();
  return org;
 }
 async read(actor:AuthUser,id?:string) {
  const org=await this.lender(actor,id);
  const row=(await this.db.execute<{id:string;png:Buffer;sha256:string}>(sql`SELECT v.id,v.png,v.sha256 FROM lender_logo_versions v
   JOIN lender_orgs l ON l.active_logo_version=v.id AND l.id=v.lender_id WHERE l.id=${org.id}`)).rows[0];
  return row?{version:row.id,sha256:row.sha256,preview:'data:image/png;base64,'+Buffer.from(row.png).toString('base64')}:{version:null,preview:null};
 }
 async upload(actor:AuthUser,file?:Express.Multer.File) {
  const org=await this.lender(actor);
  if(!file || !['image/png','image/jpeg'].includes(file.mimetype) || file.size>2*1024*1024)
   throw new BadRequestException('Choose a PNG or JPEG up to 2 MB.');
  let png:Buffer;
  try {
   const image=sharp(file.buffer,{limitInputPixels:16000000,failOn:'warning'});
   const meta=await image.metadata();
   if(!['png','jpeg'].includes(meta.format??'') || (meta.pages??1)>1) throw new Error();
   png=await image.rotate().resize(512,256,{fit:'inside',withoutEnlargement:true}).png().toBuffer();
  } catch { throw new BadRequestException('The image could not be safely decoded. Choose another PNG or JPEG.'); }
  const version=randomUUID(), hash=createHash('sha256').update(png).digest('hex');
  await this.db.transaction(async tx=>{
   await tx.execute(sql`INSERT INTO lender_logo_versions(id,lender_id,png,sha256,created_by) VALUES(${version},${org.id},${png},${hash},${actor.id})`);
   await tx.execute(sql`UPDATE lender_orgs SET active_logo_version=${version} WHERE id=${org.id}`);
   await this.audit.log(actor,'lender.logo_uploaded','lender',org.id,{version,sha256:hash},tx);
  });
  return this.read(actor);
 }
 async remove(actor:AuthUser) {
  const org=await this.lender(actor);
  await this.db.transaction(async tx=>{
   await tx.execute(sql`UPDATE lender_orgs SET active_logo_version=NULL WHERE id=${org.id}`);
   await this.audit.log(actor,'lender.logo_removed','lender',org.id,{},tx);
  });
  return {removed:true};
 }
}
@Controller('lender/logo') @Roles('LENDER')
export class LenderLogoController {
 constructor(private logos:LenderLogos) {}
 @Get() @Header('Cache-Control','private, no-store') read(@CurrentUser() a:AuthUser){return this.logos.read(a);}
 @Post() @UseInterceptors(FileInterceptor('file',{limits:{fileSize:2*1024*1024,files:1}}))
 upload(@CurrentUser() a:AuthUser,@UploadedFile() f:Express.Multer.File){return this.logos.upload(a,f);}
 @Post('remove') remove(@CurrentUser() a:AuthUser){return this.logos.remove(a);}
}
@Controller('admin/lenders/:id/logo') @Roles('ADMIN','SUPER_ADMIN')
export class OfficeLogoController {
 constructor(private logos:LenderLogos) {}
 @Get() @Header('Cache-Control','private, no-store') read(@CurrentUser() a:AuthUser,@Param('id') id:string){return this.logos.read(a,id);}
}
