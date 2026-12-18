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
import { convert } from 'html-to-text';
import { exchangeZohoCode, refreshZohoToken, readZohoState, zohoSend, zohoAuthorize, zohoGet, zohoOAuthReady } from './zoho-oauth';

type OAuthConnection = { type: 'zoho_oauth'; refreshToken: string; accountId: string; send?: boolean };
type ZohoAccount = { accountId: string; type?: string; primaryEmailAddress?: string; mailboxAddress?: string;
  incomingUserName?: string; emailAddress?: { mailId?: string; isConfirmed?: boolean }[] };
const isOAuth = (value: string): OAuthConnection | null => {
  if (!value.startsWith('{')) return null;
  try {
    const v = JSON.parse(value) as Partial<OAuthConnection>;
    return v.type === 'zoho_oauth' && typeof v.refreshToken === 'string' && /^\d+$/.test(v.accountId ?? '')
      ? v as OAuthConnection : null;
  } catch { return null; }
};
const textBody = (html: string) => convert(html.slice(0, 200000), {
  wordwrap: false, selectors: [{ selector: 'img', format: 'skip' }, { selector: 'script', format: 'skip' }]
}).slice(0, 30000);

@Injectable()
export class UserMailbox {
  constructor(@InjectDb() private db:Db,private audit:AuditService){}
  private check(a:AuthUser) {
    if(a.supportSessionId || !a.roles.some(r=>['ADMIN','SUPER_ADMIN'].includes(r)))
      throw new ForbiddenException();
  }
  async status(a:AuthUser) {
    this.check(a);
    const row=(await this.db.execute<{address:string;updated_at:Date;password_encrypted:string}>(sql`SELECT address,updated_at,password_encrypted FROM user_mail_connections WHERE user_id=${a.id}`)).rows[0];
    return {canSend:!!row && isOAuth(decryptIdentity(row.password_encrypted))?.send===true,connected:!!row,address:row?.address??null,updatedAt:row?.updated_at??null,oauthReady:zohoOAuthReady()};
  }
  async authorize(a:AuthUser,input:unknown) {
    this.check(a);
    const p=z.object({address:z.string().trim().email().max(254),send:z.boolean().optional()}).strict().safeParse(input);
    if(!p.success)throw new BadRequestException('Enter your Zoho mailbox address.');
    return zohoAuthorize(a.id,p.data.address.toLowerCase(),p.data.send);
  }
  async complete(a:AuthUser,input:unknown) {
    this.check(a);
    const p=z.object({code:z.string().min(8).max(2048),state:z.string().max(2048)}).strict().safeParse(input);
    if(!p.success)throw new BadRequestException('Start Zoho sign-in again.');
    const {address,send}=readZohoState(p.data.state,a.id);
    const tokens=await exchangeZohoCode(p.data.code);
    if(!tokens.refresh_token)throw new BadRequestException('Zoho did not provide offline access. Connect again and approve access.');
    const accounts=await zohoGet<ZohoAccount[]>('/api/accounts',tokens.access_token!);
    const match=Array.isArray(accounts)&&accounts.find(x=>x.type==='ZOHO_ACCOUNT' && /^\d+$/.test(x.accountId) &&
      [x.primaryEmailAddress,x.mailboxAddress,x.incomingUserName,...(x.emailAddress??[]).filter(e=>e.isConfirmed).map(e=>e.mailId)]
        .some(email=>email?.toLowerCase()===address));
    if(!match)throw new BadRequestException('The signed-in Zoho mailbox does not match the address entered.');
    if(send && tokens.scope && !tokens.scope.split(/[, ]+/).includes('ZohoMail.messages.CREATE'))
      throw new BadRequestException('Zoho did not grant sending access. Please reconnect.');
    const secret=encryptIdentity(JSON.stringify({send,type:'zoho_oauth',refreshToken:tokens.refresh_token,accountId:match.accountId} satisfies OAuthConnection));
    await this.db.execute(sql`INSERT INTO user_mail_connections(user_id,address,password_encrypted) VALUES(${a.id},${address},${secret})
      ON CONFLICT(user_id) DO UPDATE SET address=excluded.address,password_encrypted=excluded.password_encrypted,updated_at=now()`);
    await this.audit.log(a,'mailbox.connected','user_mailbox',a.id,{address,send,method:'zoho_oauth'});
    return {connected:true};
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
  private async oauthSession(a:AuthUser) {
    this.check(a);
    const row=(await this.db.execute<{address:string;password_encrypted:string}>(sql`SELECT address,password_encrypted FROM user_mail_connections WHERE user_id=${a.id}`)).rows[0];
    if(!row)throw new BadRequestException('Connect your Zoho mailbox first.');
    const connection=isOAuth(decryptIdentity(row.password_encrypted));
    if(!connection)return null;
    const token=await refreshZohoToken(connection.refreshToken);
    if(token.refresh_token && token.refresh_token!==connection.refreshToken) {
      const secret=encryptIdentity(JSON.stringify({...connection,refreshToken:token.refresh_token}));
      await this.db.execute(sql`UPDATE user_mail_connections SET password_encrypted=${secret},updated_at=now() WHERE user_id=${a.id} AND password_encrypted=${row.password_encrypted}`);
    }
    return {address:row.address,canSend:connection.send===true,accountId:connection.accountId,token:token.access_token!};
  }
  async send(a:AuthUser,input:unknown) {
    this.check(a);
    const parsed=z.object({
      mode:z.enum(['compose','reply','forward']),
      sender:z.string().email().max(254),
      to:z.string().trim().email().max(254),
      subject:z.string().trim().min(1).max(300).regex(/^[^\r\n\0]+$/),
      body:z.string().trim().min(1).max(50000),
      uid:z.string().regex(/^\d{1,24}\.\d{1,24}$/).optional(),
    }).strict().safeParse(input);
    if(!parsed.success || (parsed.data.mode==='compose')!==(!parsed.data.uid))
      throw new BadRequestException('Check the recipient, subject and message.');
    const {mode,sender,to,subject,body,uid}=parsed.data;
    const oauth=await this.oauthSession(a);
    if(!oauth?.canSend || oauth.address!==sender)
      throw new ForbiddenException('Refresh your mailbox and enable sending with Zoho.');
    const meta={mode,uid};
    await this.audit.log(a,'mailbox.send_requested','user_mailbox',a.id,meta);
    const messageId=await zohoSend(oauth.accountId,oauth.token,{
      fromAddress:oauth.address,toAddress:to,subject,content:body
    },mode==='reply'?uid!.split('.')[1]:undefined).catch(async error=>{
      await this.audit.log(a,'mailbox.send_unconfirmed','user_mailbox',a.id,meta);
      throw error;
    });
    // A logging failure after acceptance must never suggest resending.
    await this.audit.log(a,'mailbox.sent','user_mailbox',a.id,{...meta,messageId})
      .catch(()=>console.error('Mailbox send audit failed after Zoho acceptance'));
    return {sent:true};
  }
  async list(a:AuthUser) {
    const oauth=await this.oauthSession(a);
    if(oauth) {
      const folders=await zohoGet<{folderId:string;folderType:string}[]>('/api/accounts/'+oauth.accountId+'/folders',oauth.token);
      const folder=folders.find(f=>f.folderType==='Inbox'&&/^\d+$/.test(f.folderId));
      if(!folder)throw new ServiceUnavailableException('Zoho Inbox could not be located.');
      const rows=await zohoGet<{messageId:string;subject?:string;fromAddress?:string;receivedTime?:string}[]>(
        '/api/accounts/'+oauth.accountId+'/messages/view?folderId='+folder.folderId+'&limit=20',oauth.token);
      return {messages:rows.filter(m=>/^\d+$/.test(m.messageId)).map(m=>({uid:folder.folderId+'.'+m.messageId,
        from:m.fromAddress??'',subject:m.subject??'(No subject)',date:m.receivedTime?new Date(Number(m.receivedTime)).toISOString():''}))};
    }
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
    const oauth=await this.oauthSession(a);
    if(oauth) {
      const parts=uid.match(/^(\d{1,24})\.(\d{1,24})$/);
      if(!parts)throw new BadRequestException('Invalid message.');
      const content=await zohoGet<{content?:string}>('/api/accounts/'+oauth.accountId+'/folders/'+parts[1]+'/messages/'+parts[2]+'/content',oauth.token);
      const list=await zohoGet<{messageId:string;subject?:string;fromAddress?:string;receivedTime?:string}[]>(
        '/api/accounts/'+oauth.accountId+'/messages/view?folderId='+parts[1]+'&limit=20',oauth.token);
      const meta=list.find(m=>m.messageId===parts[2]);
      await this.audit.log(a,'mailbox.message_read','user_mailbox',a.id,{uid});
      return {uid,from:meta?.fromAddress??'',subject:meta?.subject??'Email',date:meta?.receivedTime?new Date(Number(meta.receivedTime)).toISOString():'',
        body:textBody(content.content??''),possiblyTruncated:(content.content?.length??0)>200000};
    }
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
@Roles('ADMIN','SUPER_ADMIN')
export class UserMailboxController {
  constructor(private mail:UserMailbox){}
  @Get() @Header('Cache-Control','private, no-store') status(@CurrentUser() a:AuthUser){return this.mail.status(a);}
  @Post('oauth/start') @Throttle({default:{limit:5,ttl:60000}})
  authorize(@CurrentUser() a:AuthUser,@Body() b:unknown){return this.mail.authorize(a,b);}
  @Post('oauth/complete') @Throttle({default:{limit:5,ttl:60000}})
  complete(@CurrentUser() a:AuthUser,@Body() b:unknown){return this.mail.complete(a,b);}
  @Post('send') @Throttle({default:{limit:10,ttl:60000}})
  send(@CurrentUser() a:AuthUser,@Body() b:unknown){return this.mail.send(a,b);}
  @Post('connect') @Throttle({default:{limit:5,ttl:60000}})
  connect(@CurrentUser() a:AuthUser,@Body() b:unknown){return this.mail.connect(a,b);}
  @Post('disconnect') disconnect(@CurrentUser() a:AuthUser){return this.mail.disconnect(a);}
  @Get('messages') @Header('Cache-Control','private, no-store') list(@CurrentUser() a:AuthUser){return this.mail.list(a);}
  @Get('messages/:uid') @Header('Cache-Control','private, no-store') read(@CurrentUser() a:AuthUser,@Param('uid') uid:string){return this.mail.read(a,uid);}
}
