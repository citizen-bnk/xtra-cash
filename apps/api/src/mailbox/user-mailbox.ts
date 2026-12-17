import { BadRequestException, Controller, ForbiddenException, Get, Header, Injectable, Post, Body, Param, ServiceUnavailableException } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { CurrentUser, Roles, type AuthUser } from '../common/auth';
import { InjectDb } from '../common/db.module';
import type { Db } from '../db/client';
import { AuditService } from '../common/audit.service';
import { encryptIdentity, decryptIdentity } from '../auth/identity-crypto';
import { ZohoInbox, headers, plainBody } from './zoho-inbox';

@Injectable()
export class UserMailbox {
  constructor(@InjectDb() private db:Db,private audit:AuditService){}
  private check(a:AuthUser) {
    if(a.supportSessionId || !a.roles.some(r=>['ADMIN','SUPER_ADMIN','LENDER'].includes(r)))
      throw new ForbiddenException();
  }
  async status(a:AuthUser) {
    this.check(a);
    const row=(await this.db.execute<{address:string;updated_at:Date}>(sql`SELECT address,updated_at FROM user_mail_connections WHERE user_id=${a.id}`)).rows[0];
    return {connected:!!row,address:row?.address??null,updatedAt:row?.updated_at??null};
  }
  async connect(a:AuthUser,input:unknown) {
    this.check(a);
    const parsed=z.object({address:z.string().trim().email().max(254),password:z.string().min(1).max(256)}).strict().safeParse(input);
    if(!parsed.success)throw new BadRequestException('Enter a valid Zoho email and app password.');
    const {address,password}=parsed.data;
    const imap=new ZohoInbox();
    try {await imap.open(address.toLowerCase(),password);}
    catch {throw new BadRequestException('Zoho could not verify this mailbox. Check IMAP access and your app password.');}
    finally {imap.close();}
    const secret=encryptIdentity(password);
    await this.db.execute(sql`INSERT INTO user_mail_connections(user_id,address,password_encrypted) VALUES(${a.id},${address.toLowerCase()},${secret})
      ON CONFLICT(user_id) DO UPDATE SET address=excluded.address,password_encrypted=excluded.password_encrypted,updated_at=now()`);
    await this.audit.log(a,'mailbox.connected','user_mailbox',a.id,{address:address.toLowerCase()});
    return {connected:true};
  }
  async disconnect(a:AuthUser) {
    this.check(a);
    await this.db.execute(sql`DELETE FROM user_mail_connections WHERE user_id=${a.id}`);
    await this.audit.log(a,'mailbox.disconnected','user_mailbox',a.id);
    return {connected:false};
  }
  private async session<T>(a:AuthUser,fn:(imap:ZohoInbox)=>Promise<T>) {
    this.check(a);
    const row=(await this.db.execute<{address:string;password_encrypted:string}>(sql`SELECT address,password_encrypted FROM user_mail_connections WHERE user_id=${a.id}`)).rows[0];
    if(!row)throw new BadRequestException('Connect your Zoho mailbox first.');
    const imap=new ZohoInbox();
    try {await imap.open(row.address,decryptIdentity(row.password_encrypted));return await fn(imap);}
    catch {throw new ServiceUnavailableException('Mailbox unavailable. Check your Zoho connection and try again.');}
    finally {imap.close();}
  }
  async list(a:AuthUser) {
    return this.session(a,async imap=>{
      const result=await imap.command('UID SEARCH ALL');
      const uids=(result.lines.find(l=>/^\* SEARCH(?: |$)/i.test(l))??'').split(' ').slice(2).filter(v=>/^\d+$/.test(v)).slice(-20).reverse();
      const messages=[];
      for(const uid of uids) {
        const r=await imap.command('UID FETCH '+uid+' (BODY.PEEK[HEADER.FIELDS (FROM SUBJECT DATE)])');
        const h=headers(r.literals[0]?.toString('utf8')??'');
        messages.push({uid,from:h.from??'',subject:h.subject??'(No subject)',date:h.date??''});
      }
      return {messages};
    });
  }
  async read(a:AuthUser,uid:string) {
    if(!/^\d{1,10}$/.test(uid))throw new BadRequestException('Invalid message.');
    const message=await this.session(a,async imap=>{
      const r=await imap.command('UID FETCH '+uid+' (BODY.PEEK[]<0.524288>)');
      const raw=r.literals[0]??Buffer.alloc(0);
      const head=raw.subarray(0,Math.max(0,raw.indexOf('\r\n\r\n'))).toString('utf8');
      const h=headers(head);
      return {uid,from:h.from??'',subject:h.subject??'(No subject)',date:h.date??'',body:plainBody(raw),possiblyTruncated:raw.length>=524288};
    });
    await this.audit.log(a,'mailbox.message_read','user_mailbox',a.id,{uid});
    return message;
  }
}

@Controller('mailbox')
@Roles('ADMIN','SUPER_ADMIN','LENDER')
export class UserMailboxController {
  constructor(private mail:UserMailbox){}
  @Get() @Header('Cache-Control','private, no-store') status(@CurrentUser() a:AuthUser){return this.mail.status(a);}
  @Post('connect') @Throttle({default:{limit:5,ttl:60000}})
  connect(@CurrentUser() a:AuthUser,@Body() b:unknown){return this.mail.connect(a,b);}
  @Post('disconnect') disconnect(@CurrentUser() a:AuthUser){return this.mail.disconnect(a);}
  @Get('messages') @Header('Cache-Control','private, no-store') list(@CurrentUser() a:AuthUser){return this.mail.list(a);}
  @Get('messages/:uid') @Header('Cache-Control','private, no-store') read(@CurrentUser() a:AuthUser,@Param('uid') uid:string){return this.mail.read(a,uid);}
}
