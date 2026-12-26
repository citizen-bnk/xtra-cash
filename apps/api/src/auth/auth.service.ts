import { BadRequestException, ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'crypto';
import { and, eq, gt, isNull, or, sql } from 'drizzle-orm';
import type { Role } from '@xtra/shared';
import { InjectDb } from '../common/db.module';
import { Db, DbOrTx } from '../db/client';
import { decryptIdentity, encryptIdentity, secretHash } from './identity-crypto';
import { affiliateProfiles, authChallenges, lenderOrgs, refreshTokens, users, lenderSupportSessions } from '../db/schema';
import { sanitizeUser } from '../common/pagination';
import { AuditService } from '../common/audit.service';
import { QuickRegisterDto, RegisterDto } from './auth.dto';
import { isEmail } from 'class-validator';
import { refreshTokenDays } from './config';

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const REF_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function normalisePhone(phone: string) {
  const p = phone.replace(/\s/g, '');
  return p.startsWith('0') ? `+27${p.slice(1)}` : p;
}

@Injectable()
export class AuthService {
  constructor(@InjectDb() private db: Db, private jwt: JwtService, private audit: AuditService) {}

  private newReferralCode() {
    const bytes = randomBytes(6);
    return 'XC' + Array.from(bytes, (b) => REF_ALPHABET[b % REF_ALPHABET.length]).join('');
  }

  async quickRegister(dto: QuickRegisterDto) {
    if (Buffer.byteLength(dto.password, 'utf8') > 72) throw new BadRequestException('Use a password of at most 72 UTF-8 bytes');
    const identifier = dto.identifier.trim();
    const email = isEmail(identifier) ? identifier.toLowerCase() : undefined;
    const phone = /^(\+27|0)[6-8][0-9]{8}$/.test(identifier) ? identifier : undefined;
    if (!email && !phone) throw new BadRequestException('Enter a valid email or South African mobile number');
    if (!dto.consent) throw new BadRequestException('Accept the terms to create your account');
    return this.register({ ...dto, email, phone, firstName: '', lastName: '' } as RegisterDto, true);
  }

  async register(dto: RegisterDto, quick = false) {
    const email = dto.email?.toLowerCase().trim() ?? null;
    const phone = dto.phone ? normalisePhone(dto.phone) : null;
    const existing = await this.db.query.users.findFirst({ where: or(email ? eq(users.email, email) : undefined, phone ? eq(users.phone, phone) : undefined) });
    if (existing) throw new ConflictException('An account with this email or phone already exists');
    if (!quick && dto.accountType === 'LENDER' && !dto.lenderName) throw new BadRequestException('lenderName is required for lender accounts');

    let referredById: string | null = null;
    if (dto.referralCode) {
      const ref = await this.db.query.users.findFirst({ where: eq(users.referralCode, dto.referralCode.toUpperCase().trim()) });
      if (!ref) throw new BadRequestException('Referral code not found');
      referredById = ref.id;
    }

    const roles: Role[] = dto.accountType === 'LENDER' ? ['LENDER'] : dto.accountType === 'AFFILIATE' ? ['AFFILIATE'] : ['CONSUMER'];
    const passwordHash = await bcrypt.hash(dto.password, 12);

    const user = await this.db.transaction(async (tx) => {
      const [u] = await tx
        .insert(users)
        .values({
          email,
          phone,
          passwordHash,
          firstName: dto.firstName.trim(),
          lastName: dto.lastName.trim(),
          profileComplete: !quick,
          roles,
          referralCode: this.newReferralCode(),
          referredById,
        })
        .returning();
      if (dto.accountType === 'LENDER') {
        await tx.insert(lenderOrgs).values({ ownerUserId: u.id, name: dto.lenderName?.trim() || 'My lending business', contactEmail: email ?? '', contactPhone: phone ?? '' });
      }
      if (dto.accountType === 'AFFILIATE') await tx.insert(affiliateProfiles).values({ userId: u.id });
      await this.audit.log({ id: u.id, email, roles }, 'user.registered', 'user', u.id, {
        accountType: dto.accountType,
        referredById,
        consentAt: new Date().toISOString(),
        consentVersion: 'account-creation-v1',
        ...(quick ? { profileDeferred: true } : {}),
      }, tx);
      return u;
    });

    return { user: sanitizeUser(user), ...(await this.issueTokens(user)) };
  }

  async login(identifier: string, password: string) {
    const id = identifier.trim().toLowerCase();
    const user = await this.db.query.users.findFirst({
      where: or(eq(users.email, id), eq(users.phone, /^[0+]/.test(id) ? normalisePhone(id) : id)),
    });
    // Constant-ish time: always run bcrypt even when the user is missing.
    const ok = await bcrypt.compare(password, user?.passwordHash ?? '$2a$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinva');
    if (!user || !ok) throw new UnauthorizedException('Incorrect email/phone or password');
    if (user.status === 'SUSPENDED') throw new UnauthorizedException('This account is suspended. Please contact support.');
    return { user: sanitizeUser(user), ...(await this.issueTokens(user)) };
  }

  async startPasswordReset(rawEmail: string) {
    const email = rawEmail.trim().toLowerCase();
    const user = await this.db.query.users.findFirst({ where: sql`lower(${users.email})=${email}` });
    const code = String(randomInt(100000, 1000000));
    const [challenge] = await this.db.insert(authChallenges).values({
      provider: 'password_reset', secretHash: secretHash('password-reset-id:' + randomBytes(32).toString('base64url')),
      bindingHash: secretHash('password-reset-code:' + code),
      payload: encryptIdentity(JSON.stringify({ userId: user?.id ?? null })),
      expiresAt: new Date(Date.now() + 10 * 60_000),
    }).returning({ id: authChallenges.id });
    if (user?.status === 'ACTIVE' && user.passwordHash) {
      const apiKey = process.env.RESEND_API_KEY?.trim();
      const from = process.env.NOTIFICATION_FROM_EMAIL?.trim();
      let providerStatus: number | null = null;
      if (!apiKey || !from) {
        await this.audit.log(null, 'auth.password_reset_email_failed', 'auth_challenge', challenge.id, {
          errorType: 'EmailConfigurationMissing', apiKeyConfigured: Boolean(apiKey), senderConfigured: Boolean(from),
        }).catch(() => undefined);
        return { ok: true, challengeId: challenge.id };
      }
      try {
        const response = await fetch('https://api.resend.com/emails', {
          method: 'POST', redirect: 'error',
          headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json', 'Idempotency-Key': `password-reset/${challenge.id}` },
          body: JSON.stringify({
            from, to: [email], subject: 'Your XTRA-CASH password reset code',
            text: `Your XTRA-CASH password reset code is ${code}. It expires in 10 minutes and works once. If you did not request this, ignore this message. Never share this code.`,
            html: `<div style="font-family:Arial,sans-serif;color:#241039;max-width:520px;margin:auto"><div style="background:#5b087e;color:#fff;padding:22px;border-radius:16px 16px 0 0;font-weight:bold">XTRA-CASH</div><div style="padding:24px;border:1px solid #eadcf2;border-radius:0 0 16px 16px"><h2>Reset your password</h2><p>Enter this six-digit code in XTRA-CASH:</p><p style="font-size:34px;font-weight:bold;letter-spacing:9px;color:#7900bd">${code}</p><p>This code expires in 10 minutes and works once. If you did not request it, ignore this message. Never share your code.</p></div></div>`,
          }), signal: AbortSignal.timeout(12_000),
        });
        providerStatus = response.status;
        if (!response.ok) throw new Error('Resend rejected the password reset request.');
      } catch (cause) {
        await this.audit.log(null, 'auth.password_reset_email_failed', 'auth_challenge', challenge.id, {
          errorType: cause instanceof Error ? cause.name : 'Unknown', providerStatus,
        }).catch(() => undefined);
      }
    }
    return { ok: true, challengeId: challenge.id };
  }

  async finishPasswordReset(challengeId: string, code: string, password: string) {
    if (Buffer.byteLength(password, 'utf8') > 72) throw new BadRequestException('Use a password of at most 72 UTF-8 bytes.');
    const passwordHash = await bcrypt.hash(password, 12);
    const outcome = await this.db.transaction(async tx => {
      const [challenge] = await tx.select().from(authChallenges).where(and(eq(authChallenges.id, challengeId), eq(authChallenges.provider, 'password_reset'))).for('update');
      if (!challenge || challenge.consumedAt || challenge.expiresAt <= new Date() || challenge.attempts >= 5) return 'invalid' as const;
      const submitted = Buffer.from(secretHash('password-reset-code:' + code), 'hex');
      const expected = Buffer.from(challenge.bindingHash, 'hex');
      const matches = submitted.length === expected.length && timingSafeEqual(submitted, expected);
      if (!matches) {
        const attempts = challenge.attempts + 1;
        await tx.update(authChallenges).set({ attempts, consumedAt: attempts >= 5 ? new Date() : null }).where(eq(authChallenges.id, challenge.id));
        return 'invalid' as const;
      }
      const payload = JSON.parse(decryptIdentity(challenge.payload)) as { userId: string | null };
      const [user] = payload.userId ? await tx.select().from(users).where(eq(users.id, payload.userId)).for('update') : [];
      await tx.update(authChallenges).set({ consumedAt: new Date() }).where(eq(authChallenges.id, challenge.id));
      if (!user || user.status !== 'ACTIVE' || !user.passwordHash) return 'invalid' as const;
      await tx.update(users).set({ passwordHash }).where(eq(users.id, user.id));
      await tx.update(refreshTokens).set({ revokedAt: new Date(), replacementEncrypted: null }).where(eq(refreshTokens.userId, user.id));
      await this.audit.log({ id: user.id, email: user.email, roles: user.roles }, 'auth.password_reset_completed', 'user', user.id, { sessionsRevoked: true }, tx);
      return 'ok' as const;
    });
    if (outcome !== 'ok') throw new UnauthorizedException('That code is incorrect, expired or already used. Request a new code and try again.');
    return { ok: true };
  }

  async exchangeLenderSupportCode(code: string) {
    const codeHash = sha256(code);
    return this.db.transaction(async tx => {
      const [support] = await tx.select().from(lenderSupportSessions).where(eq(lenderSupportSessions.codeHash, codeHash)).for('update');
      if (!support || support.redeemedAt || support.revokedAt || support.expiresAt <= new Date()) throw new UnauthorizedException('This support link has expired. Ask an administrator to create a new one.');
      const [admin, adminSession, lender] = await Promise.all([
        tx.query.users.findFirst({ where: eq(users.id, support.adminUserId) }),
        tx.query.refreshTokens.findFirst({ where: eq(refreshTokens.id, support.adminSessionId) }),
        tx.query.users.findFirst({ where: eq(users.id, support.lenderUserId) }),
      ]);
      if (!admin || admin.status !== 'ACTIVE' || !admin.roles.some(r => r === 'ADMIN' || r === 'SUPER_ADMIN') || !adminSession || adminSession.userId !== admin.id || adminSession.revokedAt || adminSession.expiresAt <= new Date()) throw new UnauthorizedException('The administrator session is no longer active.');
      if (!lender || lender.status !== 'ACTIVE' || !lender.roles.includes('LENDER')) throw new UnauthorizedException('This lender account is unavailable.');
      const [org] = await tx.select().from(lenderOrgs).where(eq(lenderOrgs.ownerUserId, lender.id));
      if (!org || org.accreditationStatus !== 'ACCREDITED') throw new UnauthorizedException('Only active accredited lenders can be opened.');
      await tx.update(lenderSupportSessions).set({ redeemedAt: new Date(), expiresAt: new Date(Date.now() + 4 * 60 * 60_000) }).where(eq(lenderSupportSessions.id, support.id));
      await this.audit.log({ id: admin.id, email: admin.email, roles: admin.roles, sessionId: adminSession.id }, 'admin.lender_support_redeemed', 'lender', org.id, { lenderUserId: lender.id, supportSessionId: support.id }, tx);
      return { accessToken: this.jwt.sign({ sub: lender.id, email: lender.email ?? '', roles: lender.roles, support_id: support.id, auth_time: Math.floor(Date.now() / 1000) }, { expiresIn: '4h' }), refreshToken: `support-${support.id}` };
    });
  }

  async refresh(refreshToken: string) {
    const hash = sha256(refreshToken);
    return this.db.transaction(async tx => {
      const [row] = await tx.select().from(refreshTokens).where(and(eq(refreshTokens.tokenHash, hash), gt(refreshTokens.expiresAt, new Date()))).for('update');
      if (!row) throw new UnauthorizedException('Refresh token is invalid or expired');
      const user = await tx.query.users.findFirst({ where: eq(users.id, row.userId) });
      if (!user || user.status !== 'ACTIVE') throw new UnauthorizedException('Account unavailable');
      // Parallel requests can arrive on different serverless instances. A short,
      // encrypted replay window returns the SAME replacement, never another session.
      if (row.revokedAt) {
        if (row.replacementEncrypted && Date.now() - row.revokedAt.getTime() < 10000) return JSON.parse(decryptIdentity(row.replacementEncrypted)) as { accessToken: string; refreshToken: string };
        throw new UnauthorizedException('Session has ended');
      }
      const tokens = await this.issueTokens(user, row.authenticatedAt, tx);
      await tx.update(refreshTokens).set({ revokedAt: new Date(), replacementEncrypted: encryptIdentity(JSON.stringify(tokens)) }).where(eq(refreshTokens.id, row.id));
      return tokens;
    });
  }

  async logout(refreshToken: string) {
    await this.db.update(refreshTokens).set({ revokedAt: new Date(), replacementEncrypted: null }).where(eq(refreshTokens.tokenHash, sha256(refreshToken)));
    return { ok: true };
  }

  /** Revokes every session for a user (e.g. on suspension or role change). */
  async revokeAll(userId: string) {
    await this.db.update(refreshTokens).set({ revokedAt: new Date(), replacementEncrypted: null }).where(eq(refreshTokens.userId, userId));
  }

  async issueTokens(user: { id: string; email: string | null; roles: Role[] }, authenticatedAt = new Date(), conn: DbOrTx = this.db) {
    const refreshToken = randomBytes(48).toString('base64url');
    const days = refreshTokenDays();
    const [session] = await conn.insert(refreshTokens).values({
      userId: user.id,
      tokenHash: sha256(refreshToken),
      expiresAt: new Date(Date.now() + days * 86_400_000),
      authenticatedAt,
    }).returning({ id: refreshTokens.id });
    const accessToken = this.jwt.sign({ sub: user.id, email: user.email ?? '', roles: user.roles, sid: session.id, auth_time: Math.floor(authenticatedAt.getTime() / 1000) });
    return { accessToken, refreshToken };
  }
}
