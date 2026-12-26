import { randomBytes, randomUUID } from 'node:crypto';
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Header, Injectable, NotFoundException, Param, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { hash } from 'bcryptjs';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { CurrentUser, Public, Roles, type AuthUser } from '../common/auth';
import { RequiresLiveFeature } from '../common/launch-controls';
import { InjectDb } from '../common/db.module';
import type { Db, DbOrTx } from '../db/client';
import { lenderOrgs, users } from '../db/schema';
import { AuditService } from '../common/audit.service';
import { PaydayService } from '../payday/payday.service';
import { parse } from '../payday/payday.dto';
import { DocumentDto } from './lender.dto';
import { lenderPortalPath, readLenderInvite } from './onboarding-token';
import { LenderService } from './lender.service';

const short = z.string().trim().min(2).max(120);
const invitation = z.object({ name: short, email: z.email().max(254).transform(v => v.toLowerCase()),
  contactPhone: z.string().trim().min(10).max(15).optional(),
  agencyOnboarding: z.literal(true).optional(),
  registrationNumber: z.string().trim().min(4).max(40).optional(),
  ncrNumber: z.string().trim().min(4).max(40).optional(),
}).strict();
const tokenInput = z.object({ token: z.string().length(80) }).strict();
const claimInput = tokenInput.extend({
  firstName: short.max(80), lastName: short.max(80),
  password: z.string().min(12).refine(v => Buffer.byteLength(v) <= 72, 'Use at most 72 UTF-8 bytes'),
  consent: z.literal(true),
});
const admin = (user: AuthUser) => user.roles.some(r => r === 'ADMIN' || r === 'SUPER_ADMIN');

@Injectable()
export class LenderOnboarding {
  constructor(@InjectDb() private db: Db, private audit: AuditService, private payday: PaydayService) {}

  private async access(user: AuthUser) {
    if (user.supportSessionId) throw new ForbiddenException();
    if (!admin(user)) await this.payday.assertOperational(user);
  }

  async provision(user: AuthUser, input: z.infer<typeof invitation>) {
    await this.access(user);
    if (input.agencyOnboarding && (!user.roles.includes('SUPER_ADMIN') || process.env.LENDER_AGENCY_ESIGN_ENABLED !== 'true')) throw new ForbiddenException('Lender-led onboarding is not enabled for this account.');
    if (input.agencyOnboarding && (!input.registrationNumber || !input.ncrNumber)) throw new BadRequestException('Enter the lender company and NCR numbers for this onboarding route.');
    const officeDetails = admin(user) ? { registrationNumber:input.registrationNumber, ncrNumber:input.ncrNumber } : {};
    return this.db.transaction(async tx => {
      let account = await tx.query.users.findFirst({ where: sql`lower(${users.email}) = ${input.email}` });
      const existingAccount = !!account;
      if (account && account.status !== 'ACTIVE') throw new ConflictException('This email already has a pending or suspended account.');
      if (account) {
        const priorOrg = await tx.query.lenderOrgs.findFirst({ where: eq(lenderOrgs.ownerUserId, account.id) });
        if (priorOrg) throw new ConflictException('This account already has a lender organisation.');
      } else {
        const [created] = await tx.insert(users).values({ email:input.email, firstName:'', lastName:'',
          profileComplete:false, roles:['LENDER'], status:'SUSPENDED', referralCode:'XC' + randomBytes(8).toString('hex').toUpperCase(),
        }).returning();
        account = created;
      }
      const [lender] = await tx.insert(lenderOrgs).values({ ownerUserId:account.id, name:input.name,
        contactEmail:account.email ?? input.email, contactPhone:account.phone ?? '', agencyOnboarding:input.agencyOnboarding ?? false, ...officeDetails,
      }).returning({ id:lenderOrgs.id });
      await this.invite(tx,user,lender.id,account.id);
      return { ...lender, existingAccount };
    });
  }

  private async invite(tx: DbOrTx, actor: AuthUser, lenderId: string, userId: string) {
    const id = randomUUID();
    await tx.execute(sql`UPDATE lender_onboarding_invites SET revoked_at=now()
      WHERE lender_id=${lenderId} AND claimed_at IS NULL AND revoked_at IS NULL`);
    await tx.execute(sql`INSERT INTO lender_onboarding_invites(id,lender_id,created_by,expires_at)
      VALUES(${id},${lenderId},${actor.id},now()+interval '7 days')`);
    await tx.execute(sql`INSERT INTO activity_notifications(user_id,event_key,title,body,path,cta,owner)
      VALUES(${userId},${'lender-invite:'+id},'You are invited to register as a lender',
      'Open your private invitation to set your password, complete your lender profile and submit your documents. This invitation expires in seven days.',
      ${'/lender-invite/'+id},'Register as a lender','Lender')`);
    await this.audit.log(actor,'lender.invited','lender',lenderId,{ invitationId:id },tx);
  }

  async list(actor: AuthUser) {
    await this.access(actor);
    const result = await this.db.execute(sql`SELECT i.id, i.lender_id,l.name,l.accreditation_status,i.claimed_at,i.expires_at,
      i.created_at,i.revoked_at,d.status AS email_status
      FROM lender_onboarding_invites i JOIN lender_orgs l ON l.id=i.lender_id
      LEFT JOIN activity_notifications n ON n.user_id=l.owner_user_id AND n.event_key='lender-invite:'||i.id
      LEFT JOIN notification_deliveries d ON d.notification_id=n.id AND d.channel='EMAIL'
      WHERE (${admin(actor)} OR EXISTS (SELECT 1 FROM lender_onboarding_invites original WHERE original.lender_id=i.lender_id AND original.created_by=${actor.id}))
      ORDER BY i.created_at DESC LIMIT 100`);
    return result.rows;
  }

  async invitationDelivery(lenderId: string) {
    const result = await this.db.execute(sql`SELECT i.claimed_at, i.expires_at, d.status, d.error_code
      FROM lender_onboarding_invites i JOIN lender_orgs l ON l.id=i.lender_id
      LEFT JOIN activity_notifications n ON n.user_id=l.owner_user_id AND n.event_key='lender-invite:'||i.id
      LEFT JOIN notification_deliveries d ON d.notification_id=n.id AND d.channel='EMAIL'
      WHERE i.lender_id=${lenderId} AND i.revoked_at IS NULL ORDER BY i.created_at DESC LIMIT 1`);
    return result.rows[0] ?? null;
  }

  async message(actor: AuthUser, lenderId: string, body: string) {
    if (!admin(actor) || actor.supportSessionId) throw new ForbiddenException();
    return this.db.transaction(async tx => {
      const [lender] = await tx.select({ ownerId:lenderOrgs.ownerUserId }).from(lenderOrgs).where(eq(lenderOrgs.id,lenderId)).for('update');
      if (!lender) throw new NotFoundException();
      const [account] = await tx.select().from(users).where(eq(users.id,lender.ownerId)).for('update');
      if (!account?.email || !account.roles.includes('LENDER')) throw new BadRequestException('This lender has no account email.');
      const pending = await tx.execute(sql`SELECT id FROM lender_onboarding_invites WHERE lender_id=${lenderId} AND claimed_at IS NULL LIMIT 1`);
      if (account.status === 'SUSPENDED' && !account.passwordHash && pending.rows.length) {
        await this.invite(tx,actor,lenderId,account.id);
        return { kind:'invitation' };
      }
      if (account.status !== 'ACTIVE') throw new BadRequestException('Restore the lender account before requesting documents.');
      await tx.execute(sql`INSERT INTO activity_notifications(user_id,event_key,title,body,path,cta,owner)
        VALUES(${account.id},${'lender-message:'+randomUUID()},'Action requested on your lender profile',${body},
        ${lenderPortalPath},'Open profile and upload documents','Lender')`);
      await this.audit.log(actor,'lender.document_request','lender',lenderId,{},tx);
      return { kind:'message' };
    });
  }

  private id(token: string) {
    const id=readLenderInvite(token);
    if (!id) throw new NotFoundException('Invitation unavailable. Ask XTRA-CASH for a new link.');
    return id;
  }

  async open(token: string) {
    const id=this.id(token);
    const result=await this.db.execute(sql`SELECT l.name, u.email, (u.status='ACTIVE') AS "existingAccount" FROM lender_onboarding_invites i JOIN lender_orgs l ON l.id=i.lender_id
      JOIN users u ON u.id=l.owner_user_id WHERE i.id=${id} AND i.claimed_at IS NULL AND i.revoked_at IS NULL AND i.expires_at>now()
      AND ((u.status='SUSPENDED' AND u.password_hash IS NULL AND 'LENDER'=ANY(u.roles)) OR u.status='ACTIVE')`);
    if (!result.rows.length) throw new NotFoundException('Invitation unavailable. Ask XTRA-CASH for a new link.');
    return result.rows[0];
  }

  async accept(token: string, actor: AuthUser) {
    const id=this.id(token);
    await this.db.transaction(async tx => {
      const result=await tx.execute<{ lender_id:string; owner_user_id:string; email:string; roles:string[] }>(sql`SELECT l.id lender_id,l.owner_user_id,u.email,u.roles FROM lender_onboarding_invites i JOIN lender_orgs l ON l.id=i.lender_id JOIN users u ON u.id=l.owner_user_id WHERE i.id=${id} AND i.claimed_at IS NULL AND i.revoked_at IS NULL AND i.expires_at>now() FOR UPDATE OF i,l,u`);
      const invite=result.rows[0];
      if (!invite || invite.owner_user_id!==actor.id || invite.email?.toLowerCase()!==actor.email?.toLowerCase())
        throw new NotFoundException('This invitation does not match the signed-in account.');
      const claimed=await tx.execute(sql`UPDATE lender_onboarding_invites SET claimed_at=now() WHERE id=${id} AND claimed_at IS NULL AND revoked_at IS NULL AND expires_at>now() RETURNING id`);
      if (!claimed.rows.length) throw new NotFoundException('Invitation unavailable. Ask XTRA-CASH for a new link.');
      if (!invite.roles.includes('LENDER')) await tx.update(users).set({ roles: sql`array_append(${users.roles}, 'LENDER'::role)` }).where(eq(users.id, actor.id));
      await tx.update(lenderOrgs).set({ contactEmail: invite.email, contactPhone: sql`coalesce((select phone from users where id=${actor.id}), '')` }).where(eq(lenderOrgs.id, invite.lender_id));
      await tx.execute(sql`INSERT INTO activity_notifications(user_id,event_key,title,body,path,cta,owner)
        VALUES(${actor.id},${'lender-registered:'+id},'Your lender access is ready',
        'Your existing XTRA-CASH profile is now linked. Continue with business details and accreditation documents.',
        ${lenderPortalPath},'Complete lender profile','Lender')`);
      await this.audit.log(actor,'lender.invitation_accepted','lender',invite.lender_id,{ existingAccount:true },tx);
    });
    return { registered:true, linkedExistingAccount:true };
  }

  async claim(input: z.infer<typeof claimInput>) {
    const id=this.id(input.token);
    await this.open(input.token);
    const passwordHash=await hash(input.password,12);
    await this.db.transaction(async tx => {
      const target=await tx.execute<{ lender_id:string }>(sql`SELECT lender_id FROM lender_onboarding_invites WHERE id=${id}`);
      const [lender]=await tx.select().from(lenderOrgs).where(eq(lenderOrgs.id,target.rows[0]?.lender_id ?? '')).for('update');
      if (!lender) throw new NotFoundException('Invitation unavailable.');
      const claimed=await tx.execute(sql`UPDATE lender_onboarding_invites SET claimed_at=now()
        WHERE id=${id} AND lender_id=${lender.id} AND claimed_at IS NULL AND revoked_at IS NULL AND expires_at>now() RETURNING id`);
      const [account]=await tx.select().from(users).where(eq(users.id,lender.ownerUserId)).for('update');
      if (!claimed.rows.length || account?.status!=='SUSPENDED' || account.passwordHash || !account.roles.includes('LENDER'))
        throw new NotFoundException('Invitation unavailable. Ask XTRA-CASH for a new link.');
      await tx.update(users).set({firstName:input.firstName,lastName:input.lastName,passwordHash,profileComplete:true,status:'ACTIVE'}).where(eq(users.id,account.id));
      await tx.update(lenderOrgs).set({ contactEmail: account.email ?? '', contactPhone: account.phone ?? '' }).where(eq(lenderOrgs.id,lender.id));
      await tx.execute(sql`INSERT INTO activity_notifications(user_id,event_key,title,body,path,cta,owner)
        VALUES(${account.id},${'lender-registered:'+id},'Your lender account is ready',
        'Sign in to complete your business details and upload your accreditation documents.',
        ${lenderPortalPath},'Complete lender profile','Lender')`);
      await this.audit.log({...account,roles:['LENDER']},'lender.invitation_claimed','lender',lender.id,{ consentVersion:'lender-registration-v1' },tx);
    });
    return { registered:true };
  }
}

@Controller('lender-onboarding')
@Roles('SALES_REP','ADMIN','SUPER_ADMIN')
export class LenderOnboardingController {
  constructor(private onboarding:LenderOnboarding, private lender:LenderService) {}
  @Roles('SUPER_ADMIN') @Get('agency-configuration') @Header('Cache-Control','private, no-store')
  agencyConfiguration(@CurrentUser() actor:AuthUser) {
    return { enabled: !actor.supportSessionId && process.env.LENDER_AGENCY_ESIGN_ENABLED === 'true' };
  }
  @Get('invitations') @Header('Cache-Control','private, no-store') list(@CurrentUser() actor:AuthUser) { return this.onboarding.list(actor); }
  @RequiresLiveFeature('lenderOnboarding') @Post('invitations') @Throttle({ default:{ limit:12,ttl:60000 } })
  provision(@CurrentUser() actor:AuthUser,@Body() body:unknown) { return this.onboarding.provision(actor,parse(invitation,body)); }
  @Roles('ADMIN','SUPER_ADMIN') @Get('organisations/:id/invitation-delivery')
  @Header('Cache-Control','private, no-store')
  invitationDelivery(@Param('id') id: string) {
    return this.onboarding.invitationDelivery(id);
  }

  @Roles('ADMIN','SUPER_ADMIN') @Post('organisations/:id/message')
  message(@CurrentUser() actor:AuthUser,@Param('id') id:string,@Body() payload:unknown) {
    return this.onboarding.message(actor,id,parse(z.object({ message:z.string().trim().min(3).max(1000) }).strict(),payload).message);
  }
  @Roles('ADMIN','SUPER_ADMIN') @Post('organisations/:id/submit')
  submit(@CurrentUser() actor:AuthUser,@Param('id') id:string) {
    return this.lender.submitAccreditation(actor,false,id);
  }
  @Roles('ADMIN','SUPER_ADMIN') @Post('organisations/:id/documents')
  @UseInterceptors(FileInterceptor('file',{limits:{fileSize:4*1024*1024}}))
  upload(@CurrentUser() actor:AuthUser,@Param('id') id:string,@Body() dto:DocumentDto,@UploadedFile() file:Express.Multer.File) {
    if (actor.supportSessionId) throw new ForbiddenException();
    return this.lender.storeDocument(actor,id,dto.type,file);
  }
  @Public() @Post('open') @Header('Cache-Control','no-store') @Throttle({ default:{ limit:20,ttl:60000 } })
  open(@Body() payload:unknown) { return this.onboarding.open(parse(tokenInput,payload).token); }
  @Public() @Post('claim') @Header('Cache-Control','no-store') @Throttle({ default:{ limit:8,ttl:60000 } })
  claim(@Body() payload:unknown) { return this.onboarding.claim(parse(claimInput,payload)); }
  @Roles('CONSUMER','LENDER','AFFILIATE','ADMIN','SUPER_ADMIN','SALES_REP')
  @Post('accept') accept(@CurrentUser() actor:AuthUser,@Body() payload:unknown) { return this.onboarding.accept(parse(tokenInput,payload).token,actor); }
}
