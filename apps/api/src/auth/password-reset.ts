import { createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { BadRequestException, Body, Controller, HttpCode, Injectable, Logger, Post, ServiceUnavailableException } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { PASSWORD_RESET_CODE_LENGTH, PASSWORD_RESET_FORMAT, PASSWORD_RESET_MIN_PASSWORD_LENGTH } from '@xtra/shared';
import { IsEmail, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { and, desc, eq, gt, inArray, isNull, sql } from 'drizzle-orm';
import * as bcrypt from 'bcryptjs';
import { Public } from '../common/auth';
import { AuditService } from '../common/audit.service';
import { InjectDb } from '../common/db.module';
import type { Db, DbOrTx } from '../db/client';
import { authChallenges, refreshTokens, users } from '../db/schema';

const provider = 'password_reset';
const otpProvider = 'password_reset_otp';
const maxOtpAttempts = 5;
const resetCodePattern = new RegExp(`^(?:[0-9]{${PASSWORD_RESET_CODE_LENGTH}}|[A-Za-z0-9_-]{43})$`);
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const otpHash = (id: string, code: string) => createHmac('sha256', process.env.JWT_SECRET!)
  .update(`xtra-cash:password-reset:${id}:${code}`).digest('hex');
const recoveryError = () => new BadRequestException('This reset code is invalid or expired. Request a new code.');

class RequestReset {
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsOptional()
  @IsIn([PASSWORD_RESET_FORMAT])
  format?: typeof PASSWORD_RESET_FORMAT;
}

class FinishReset {
  @IsString()
  @Matches(resetCodePattern)
  code!: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  email?: string;

  @IsString()
  @MinLength(PASSWORD_RESET_MIN_PASSWORD_LENGTH)
  @MaxLength(72)
  password!: string;
}

@Injectable()
export class PasswordResetService {
  private readonly logger = new Logger(PasswordResetService.name);

  constructor(@InjectDb() private db: Db, private audit: AuditService) {}

  async request(email: string, format?: typeof PASSWORD_RESET_FORMAT) {
    const apiKey = process.env.PASSWORD_RESET_RESEND_KEY;
    const from = process.env.PASSWORD_RESET_FROM_EMAIL;
    if (!apiKey || !from) {
      const message = process.env.XTRA_ENVIRONMENT === 'uat'
        ? 'UAT reset email is unavailable. Ask your UAT super admin for help.'
        : 'Password reset email is unavailable. Contact XTRA-CASH support.';
      throw new ServiceUnavailableException({ message, code: 'FEATURE_UNAVAILABLE' });
    }
    const minimumResponse = setTimeout(2200);
    try {
      const sixDigit = format === PASSWORD_RESET_FORMAT;
      const code = sixDigit
        ? String(randomInt(10 ** PASSWORD_RESET_CODE_LENGTH)).padStart(PASSWORD_RESET_CODE_LENGTH, '0')
        : randomBytes(32).toString('base64url');
      const resetProvider = sixDigit ? otpProvider : provider;
      const challengeId = randomUUID();
      const candidate = await this.db.transaction(async tx => {
        const accounts = await tx.select({ id: users.id, email: users.email }).from(users)
          .where(and(sql`lower(${users.email}) = ${email.trim().toLowerCase()}`, eq(users.status, 'ACTIVE'))).limit(2).for('update');
        const [account] = accounts;
        if (accounts.length !== 1 || !account.email) return;
        const bindingHash = hash(account.id);
        const [recent] = await tx.select({ id: authChallenges.id }).from(authChallenges).where(and(
          eq(authChallenges.provider, resetProvider), eq(authChallenges.bindingHash, bindingHash),
          gt(authChallenges.createdAt, new Date(Date.now() - 60_000)),
        )).limit(1);
        if (recent) return;
        if (sixDigit) {
          await tx.update(authChallenges).set({ consumedAt: new Date() }).where(and(
            eq(authChallenges.provider, otpProvider), eq(authChallenges.bindingHash, bindingHash), isNull(authChallenges.consumedAt),
          ));
        }
        const [challenge] = await tx.insert(authChallenges).values({
          id: challengeId, provider: resetProvider, secretHash: sixDigit ? otpHash(challengeId, code) : hash(code),
          bindingHash, payload: JSON.stringify({ id: account.id, email: account.email }),
          expiresAt: new Date(Date.now() + 15 * 60_000),
        }).returning({ id: authChallenges.id });
        return { email: account.email, challengeId: challenge.id };
      });
      if (candidate) {
        const subject = process.env.XTRA_ENVIRONMENT === 'uat' ? 'XTRA-CASH UAT password reset' : 'XTRA-CASH password reset';
        const text = `Enter this ${sixDigit ? 'six-digit ' : ''}code in XTRA-CASH to reset your password:\n\n${code}\n\nIt expires in 15 minutes. If you did not request this, ignore this email.`;
        const sent = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: { authorization: 'Bearer ' + apiKey, 'content-type': 'application/json', 'idempotency-key': candidate.challengeId },
          body: JSON.stringify({ from, to: [candidate.email], subject, text }),
          signal: AbortSignal.timeout(1700),
        }).then(response => response.ok, () => false);
        if (!sent) {
          this.logger.warn('The password reset email provider did not accept a message.');
          await this.db.update(authChallenges).set({ consumedAt: new Date() })
            .where(eq(authChallenges.id, candidate.challengeId));
        }
      }
      return { ok: true };
    } finally {
      await minimumResponse;
    }
  }

  async finish(code: string, password: string, email?: string) {
    if (Buffer.byteLength(password, 'utf8') > 72) throw new BadRequestException('Password must be at most 72 UTF-8 bytes.');
    if (code.length === PASSWORD_RESET_CODE_LENGTH) {
      if (!email) throw recoveryError();
      const accepted = await this.db.transaction(async tx => {
        const [account] = await tx.select({ id: users.id, email: users.email }).from(users).where(and(
          eq(users.email, email.trim().toLowerCase()), eq(users.status, 'ACTIVE'),
        )).for('update');
        if (!account) return false;
        const challenge = await tx.query.authChallenges.findFirst({
          where: and(eq(authChallenges.provider, otpProvider), eq(authChallenges.bindingHash, hash(account.id)),
            isNull(authChallenges.consumedAt), gt(authChallenges.expiresAt, new Date())),
          orderBy: desc(authChallenges.createdAt),
        });
        if (!challenge || challenge.attempts >= maxOtpAttempts) return false;
        const matches = timingSafeEqual(Buffer.from(otpHash(challenge.id, code), 'hex'), Buffer.from(challenge.secretHash, 'hex'));
        if (!matches) {
          const attempts = challenge.attempts + 1;
          await tx.update(authChallenges).set({
            attempts, consumedAt: attempts >= maxOtpAttempts ? new Date() : null,
          }).where(eq(authChallenges.id, challenge.id));
          return false;
        }
        await this.complete(tx, account.id, await bcrypt.hash(password, 12));
        return true;
      });
      if (!accepted) throw recoveryError();
      return { ok: true };
    }
    const conditions = and(eq(authChallenges.provider, provider), eq(authChallenges.secretHash, hash(code)),
      isNull(authChallenges.consumedAt), gt(authChallenges.expiresAt, new Date()));
    const challenge = await this.db.query.authChallenges.findFirst({ where: conditions });
    if (!challenge) throw recoveryError();
    const subject = JSON.parse(challenge.payload) as { id: string; email: string };
    const passwordHash = await bcrypt.hash(password, 12);
    await this.db.transaction(async tx => {
      const [account] = await tx.select({ id: users.id }).from(users).where(and(
        eq(users.id, subject.id), eq(users.email, subject.email), eq(users.status, 'ACTIVE'),
      )).for('update');
      if (!account) throw recoveryError();
      const [claimed] = await tx.update(authChallenges).set({ consumedAt: new Date() })
        .where(and(eq(authChallenges.id, challenge.id), isNull(authChallenges.consumedAt), gt(authChallenges.expiresAt, new Date())))
        .returning({ id: authChallenges.id });
      if (!claimed) throw recoveryError();
      await this.complete(tx, account.id, passwordHash);
    });
    return { ok: true };
  }

  private async complete(tx: DbOrTx, userId: string, passwordHash: string) {
    await tx.update(users).set({ passwordHash }).where(eq(users.id, userId));
    await tx.update(authChallenges).set({ consumedAt: new Date() }).where(and(
      inArray(authChallenges.provider, [provider, otpProvider]),
      eq(authChallenges.bindingHash, hash(userId)), isNull(authChallenges.consumedAt),
    ));
    await tx.update(refreshTokens).set({ revokedAt: new Date(), replacementEncrypted: null }).where(eq(refreshTokens.userId, userId));
    await this.audit.log(null, 'user.password_reset_by_email', 'user', userId, { sessionsRevoked: true }, tx);
  }
}

@Public()
@Controller('auth/password-reset')
export class PasswordResetController {
  constructor(private service: PasswordResetService) {}

  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(200)
  @Post('request')
  request(@Body() body: RequestReset) { return this.service.request(body.email, body.format); }

  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  @HttpCode(200)
  @Post('finish')
  finish(@Body() body: FinishReset) { return this.service.finish(body.code, body.password, body.email); }
}
