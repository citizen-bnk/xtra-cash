import { BadRequestException, ConflictException, Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { createHash, randomBytes, randomInt } from 'crypto';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { InjectDb } from '../common/db.module';
import { companyAddress, companySender } from '../common/company-email-directory';
import { Db } from '../db/client';
import { affiliateProfiles, authChallenges, kycProfiles, lenderOrgs, loginIdentities, personalVerifications, users } from '../db/schema';
import { AuditService } from '../common/audit.service';
import { loadJose } from '../common/esm';
import type { AuthUser } from '../common/auth';
import { sanitizeUser } from '../common/pagination';
import { validateIdentity } from '../personal-loans/personal.service';
import { ageOn } from '@xtra/shared';
import { AuthService, normalisePhone } from './auth.service';
import { decryptIdentity, encryptIdentity, secretHash } from './identity-crypto';
import { CompleteProfileDto, GoogleStartDto, IdentitySignupDto, OtpFinishDto, OtpStartDto, SocialAccountSignupDto, SocialAccountStartDto, SocialFinishDto, SocialStartDto } from './passwordless.dto';
import { vaultDocuments } from '../personal-loans/vault.schema';
import { LaunchControlsService } from '../common/launch-controls';

const nonce = () => randomBytes(32).toString('base64url');
export function providerConfiguration(env = process.env) {
  return {
    google: !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.AUTH_WEB_ORIGIN),
    linkedin: !!(env.LINKEDIN_CLIENT_ID && env.LINKEDIN_CLIENT_SECRET && env.AUTH_WEB_ORIGIN),
    apple: !!(env.APPLE_CLIENT_ID && env.APPLE_CLIENT_SECRET && env.AUTH_WEB_ORIGIN),
    whatsapp: !!(env.WHATSAPP_ACCESS_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID && env.WHATSAPP_OTP_TEMPLATE && env.WHATSAPP_API_VERSION),
    identity: !!(env.IDENTITY_PROVIDER_URL && env.IDENTITY_PROVIDER_API_KEY),
  };
}

@Injectable()
export class PasswordlessService {
  constructor(@InjectDb() private db: Db, private auth: AuthService, private audit: AuditService, private launch: LaunchControlsService) {}
  async configuration() {
    const [googleLive, linkedinLive] = await Promise.all([this.launch.isLive('googleSignIn'), this.launch.isLive('linkedinSignIn')]);
    const configured = providerConfiguration();
    return { ...configured, google: configured.google && googleLive, linkedin: configured.linkedin && linkedinLive };
  }

  async startSensitiveProfileUpdate(user: AuthUser, raw: unknown) {
    const input = z.object({
      firstName: z.string().trim().min(1).max(80).optional(),
      lastName: z.string().trim().min(1).max(80).optional(),
      email: z.string().trim().email().max(254).transform(v => v.toLowerCase()).optional(),
      phone: z.string().trim().regex(/^(\+27|0)[6-8]\d{8}$/).optional(),
      identityType: z.enum(['ID','PASSPORT']).optional(),
      identityNumber: z.string().trim().min(6).max(20).optional(),
      dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      address: z.string().trim().min(5).max(300).optional(),
      affiliateBankName: z.string().trim().min(2).max(60).optional(),
      affiliateBankAccountNumber: z.string().regex(/^\d{6,16}$/).optional(),
      sourceDocumentId: z.string().uuid().optional(),
    }).strict().refine(v => Object.keys(v).length > 0, 'Enter at least one change')
      .refine(v => (!!v.affiliateBankName === !!v.affiliateBankAccountNumber), 'Enter both affiliate bank details.').parse(raw);
    if (input.identityNumber && !input.identityType) throw new BadRequestException('Choose the ID or passport type.');
    if (input.identityNumber && input.identityType) {
      const identity = validateIdentity(input.identityType, input.identityNumber, input.dateOfBirth);
      if (identity.dateOfBirth && ageOn(identity.dateOfBirth) < 18) throw new BadRequestException('The date of birth must be for an adult.');
    }
    const current = await this.db.query.users.findFirst({ where: eq(users.id, user.id) });
    if (!current?.email) throw new BadRequestException('Add an email address to your account before changing sensitive details.');
    if (input.sourceDocumentId) {
      const source = await this.db.query.vaultDocuments.findFirst({ where: and(eq(vaultDocuments.id, input.sourceDocumentId), eq(vaultDocuments.userId, user.id)) });
      if (!source || source.status !== 'EXTRACTED' || !source.extracted) throw new BadRequestException('The source document is unavailable for profile review.');
      if ((input.identityNumber || input.dateOfBirth || input.firstName || input.lastName) && source.type !== 'ID_DOCUMENT') throw new BadRequestException('Identity details must come from an ID document.');
      if (input.address && !['ID_DOCUMENT', 'PROOF_OF_ADDRESS'].includes(source.type)) throw new BadRequestException('Address details must come from an identity or address document.');
    }
    if (input.dateOfBirth && current.identityEncrypted) {
      const suppliedDob = new Date(`${input.dateOfBirth}T00:00:00.000Z`);
      if (!Number.isFinite(suppliedDob.getTime()) || suppliedDob > new Date() || ageOn(suppliedDob) < 18 || ageOn(suppliedDob) > 100) throw new BadRequestException('Enter a valid date of birth for an adult.');
      const type = input.identityType ?? current.identityType;
      if (type) {
        const identityNumber = input.identityNumber ?? decryptIdentity(current.identityEncrypted);
        const identity = validateIdentity(type, identityNumber, input.dateOfBirth);
        if (type === 'ID' && identity.dateOfBirth?.toISOString().slice(0, 10) !== suppliedDob.toISOString().slice(0, 10)) throw new BadRequestException('The date of birth must match the South African ID number.');
      }
    } else if (input.dateOfBirth) {
      const suppliedDob = new Date(`${input.dateOfBirth}T00:00:00.000Z`);
      if (!Number.isFinite(suppliedDob.getTime()) || suppliedDob > new Date() || ageOn(suppliedDob) < 18 || ageOn(suppliedDob) > 100) throw new BadRequestException('Enter a valid date of birth for an adult.');
    }
    if (input.email && input.email !== current.email.toLowerCase()) {
      const duplicate = await this.db.query.users.findFirst({ where: sql`lower(${users.email}) = ${input.email}` });
      if (duplicate && duplicate.id !== user.id) throw new ConflictException('That email is already linked to another account.');
    }
    if (input.phone) {
      input.phone = normalisePhone(input.phone);
      const duplicate = await this.db.query.users.findFirst({ where: eq(users.phone, input.phone) });
      if (duplicate && duplicate.id !== user.id) throw new ConflictException('That mobile number is already linked to another account.');
    }
    if (input.affiliateBankName || input.affiliateBankAccountNumber) {
      if (!current.roles.includes('AFFILIATE') || !await this.db.query.affiliateProfiles.findFirst({ where: eq(affiliateProfiles.userId, user.id) }))
        throw new BadRequestException('Join the affiliate programme before adding payout bank details.');
    }
    const code = String(randomInt(100000, 1000000));
    const codeSalt = nonce();
    const newEmailCode = input.email && input.email !== current.email.toLowerCase() ? String(randomInt(100000, 1000000)) : null;
    const newEmailSalt = newEmailCode ? nonce() : null;
    const [challenge] = await this.db.insert(authChallenges).values({
      provider: 'sensitive_profile_update', secretHash: secretHash(nonce()), bindingHash: secretHash(code + ':' + codeSalt),
      payload: encryptIdentity(JSON.stringify({ userId: user.id, changes: input, codeSalt, newEmailCodeHash: newEmailCode && newEmailSalt ? secretHash(newEmailCode + ':' + newEmailSalt) : null, newEmailSalt })),
      expiresAt: new Date(Date.now() + 10 * 60_000),
    }).returning({ id: authChallenges.id });
    if (!process.env.RESEND_API_KEY || !process.env.NOTIFICATION_FROM_EMAIL) {
      await this.db.update(authChallenges).set({ consumedAt: new Date() }).where(eq(authChallenges.id, challenge.id));
      throw new ServiceUnavailableException('Email verification is not configured. No profile changes were made.');
    }
    const baseMessage = (recipient: string, value: string, subject: string) => fetch('https://api.resend.com/emails', {
      method: 'POST', headers: { authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'content-type': 'application/json' },
      body: JSON.stringify({ from: companySender('support'), to: [recipient], reply_to: companyAddress('support'), subject,
        html: `<div style="font-family:Arial,sans-serif;color:#241039;max-width:520px;margin:auto"><div style="background:#5b087e;color:#fff;padding:22px;border-radius:16px 16px 0 0;font-weight:bold">XTRA-CASH</div><div style="padding:24px;border:1px solid #eadcf2;border-radius:0 0 16px 16px"><h2>Confirm your profile changes</h2><p>Enter this code in XTRA-CASH to confirm the requested update:</p><p style="font-size:30px;font-weight:bold;letter-spacing:8px;color:#7900bd">${value}</p><p>This code expires in 10 minutes. If you did not request this, you can ignore this email.</p></div></div>`,
        text: `XTRA-CASH profile verification code: ${value}. It expires in 10 minutes. If you did not request this, ignore this email.` }),
      signal: AbortSignal.timeout(8000),
    });
    const sent = await baseMessage(current.email, code, 'Your XTRA-CASH profile verification code');
    if (!sent.ok) {
      await this.db.update(authChallenges).set({ consumedAt: new Date() }).where(eq(authChallenges.id, challenge.id));
      throw new ServiceUnavailableException('We could not send the verification code. No profile changes were made.');
    }
    if (newEmailCode && input.email) {
      const second = await baseMessage(input.email, newEmailCode, 'Confirm your new XTRA-CASH email');
      if (!second.ok) {
        await this.db.update(authChallenges).set({ consumedAt: new Date() }).where(eq(authChallenges.id, challenge.id));
        throw new ServiceUnavailableException('We could not verify the new email address. No profile changes were made.');
      }
    }
    await this.audit.log(user, 'profile.sensitive_update_requested', 'user', user.id, { fields: Object.keys(input).filter(key => key !== 'sourceDocumentId'), newEmail: !!newEmailCode, sourceDocumentId: input.sourceDocumentId ?? null });
    return { challengeId: challenge.id, expiresInSeconds: 600, currentEmail: current.email, newEmailVerificationRequired: !!newEmailCode };
  }

  async finishSensitiveProfileUpdate(user: AuthUser, raw: unknown) {
    const input = z.object({ challengeId: z.string().uuid(), code: z.string().regex(/^\d{6}$/), newEmailCode: z.string().regex(/^\d{6}$/).optional() }).strict().parse(raw);
    const applied = await this.db.transaction(async tx => {
      const [challenge] = await tx.select().from(authChallenges).where(eq(authChallenges.id, input.challengeId)).for('update');
      if (!challenge || challenge.provider !== 'sensitive_profile_update' || challenge.consumedAt || challenge.expiresAt < new Date() || challenge.attempts >= 5) return { error: 'expired' as const };
      const payload = JSON.parse(decryptIdentity(challenge.payload)) as { userId: string; changes: Record<string,string>; codeSalt: string; newEmailCodeHash: string | null; newEmailSalt: string | null };
      const validOld = challenge.bindingHash === secretHash(input.code + ':' + payload.codeSalt);
      const validNew = !payload.newEmailCodeHash || (!!input.newEmailCode && !!payload.newEmailSalt && payload.newEmailCodeHash === secretHash(input.newEmailCode + ':' + payload.newEmailSalt));
      if (payload.userId !== user.id || !validOld || !validNew) {
        const attempts = challenge.attempts + 1;
        await tx.update(authChallenges).set({ attempts, ...(attempts >= 5 ? { consumedAt: new Date() } : {}) }).where(eq(authChallenges.id, challenge.id));
        return { error: 'code' as const };
      }
      const [account] = await tx.select().from(users).where(eq(users.id, user.id)).for('update');
      if (!account) return { error: 'account' as const };
      const changes = payload.changes;
      if (changes.email && changes.email !== account.email?.toLowerCase()) {
        const duplicate = await tx.query.users.findFirst({ where: sql`lower(${users.email}) = ${changes.email}` });
        if (duplicate && duplicate.id !== user.id) return { error: 'duplicate' as const };
      }
      if (changes.phone) {
        const duplicate = await tx.query.users.findFirst({ where: eq(users.phone, changes.phone) });
        if (duplicate && duplicate.id !== user.id) return { error: 'duplicate' as const };
      }
      if (changes.affiliateBankName || changes.affiliateBankAccountNumber) {
        if (!account.roles.includes('AFFILIATE') || !changes.affiliateBankName || !/^\d{6,16}$/.test(changes.affiliateBankAccountNumber ?? '')) return { error: 'invalid' as const };
        const affiliate = await tx.query.affiliateProfiles.findFirst({ where: eq(affiliateProfiles.userId, user.id) });
        if (!affiliate) return { error: 'account' as const };
      }
      let identityHash: string | undefined;
      let identityEncrypted: string | null | undefined;
      let identityType: 'ID' | 'PASSPORT' | undefined;
      if (changes.identityNumber && changes.identityType) {
        const normal = changes.identityNumber.trim().toUpperCase();
        const checked = validateIdentity(changes.identityType as 'ID'|'PASSPORT', normal, changes.dateOfBirth);
        const key = secretHash(changes.identityType + ':' + normal);
        const duplicate = await tx.query.users.findFirst({ where: eq(users.identityHash, key) });
        if (duplicate && duplicate.id !== user.id) return { error: 'duplicate' as const };
        const kycIdNumber = changes.identityType === 'PASSPORT' ? `PASSPORT:${normal}` : normal;
        const duplicateKyc = await tx.query.kycProfiles.findFirst({ where: eq(kycProfiles.idNumber, kycIdNumber) });
        if (duplicateKyc && duplicateKyc.userId !== user.id) return { error: 'duplicate' as const };
        if (account.identityHash !== key) { identityHash = key; identityEncrypted = encryptIdentity(normal); identityType = changes.identityType as 'ID'|'PASSPORT'; }
        const inferredDob = checked.dateOfBirth?.toISOString().slice(0,10);
        if (!changes.dateOfBirth && inferredDob) changes.dateOfBirth = inferredDob;
      }
      const dob = changes.dateOfBirth ? new Date(`${changes.dateOfBirth}T00:00:00.000Z`) : undefined;
      if (dob && (!Number.isFinite(dob.getTime()) || dob > new Date() || ageOn(dob) < 18 || ageOn(dob) > 100)) return { error: 'invalid' as const };
      if (dob && (identityType ?? account.identityType) === 'ID' && (identityEncrypted || account.identityEncrypted)) {
        const number = identityEncrypted ? decryptIdentity(identityEncrypted) : decryptIdentity(account.identityEncrypted!);
        const idBirth = validateIdentity('ID', number).dateOfBirth?.toISOString().slice(0,10);
        if (idBirth !== dob.toISOString().slice(0,10)) return { error: 'invalid' as const };
      }
      const kyc = await tx.query.kycProfiles.findFirst({ where: eq(kycProfiles.userId, user.id) });
      const verification = await tx.query.personalVerifications.findFirst({ where: eq(personalVerifications.userId, user.id) });
      const dobChanged = !!dob && (!kyc?.dateOfBirth || kyc.dateOfBirth.toISOString().slice(0,10) !== dob.toISOString().slice(0,10));
      const addressChanged = !!changes.address && changes.address !== account.address;
      const identityChanged = !!identityHash || dobChanged || addressChanged;
      await tx.update(users).set({
        ...(changes.firstName ? { firstName: changes.firstName, profileComplete: !!(changes.firstName && (changes.lastName || account.lastName)) } : {}),
        ...(changes.lastName ? { lastName: changes.lastName, profileComplete: !!((changes.firstName || account.firstName) && changes.lastName) } : {}),
        ...(changes.email ? { email: changes.email } : {}), ...(changes.phone ? { phone: changes.phone } : {}),
        ...(identityHash ? { identityType: identityType!, identityHash, identityEncrypted } : {}),
        ...(changes.address ? { address: changes.address } : {}),
      }).where(eq(users.id, user.id));
      if (kyc && identityChanged) await tx.update(kycProfiles).set({
        ...(identityHash && changes.identityType ? { idNumber: changes.identityType === 'PASSPORT' ? `PASSPORT:${changes.identityNumber!.trim().toUpperCase()}` : changes.identityNumber!.trim().toUpperCase() } : {}),
        ...(dob ? { dateOfBirth: dob } : {}), status: 'PENDING', verifiedAt: null, rejectionReason: null,
      }).where(eq(kycProfiles.userId, user.id));
      if (verification) await tx.update(personalVerifications).set({
        ...(identityHash && changes.identityType ? { identityType: changes.identityType as 'ID'|'PASSPORT', identityNumber: changes.identityNumber!.trim().toUpperCase() } : {}),
        ...(changes.phone ? { mobile: changes.phone } : {}), ...(changes.address ? { address: changes.address } : {}),
        ...(identityChanged ? { status: 'PENDING', reason: 'Profile details changed and need review.', reviewedById: null } : {}),
      }).where(eq(personalVerifications.userId, user.id));
      if (changes.affiliateBankName && changes.affiliateBankAccountNumber) await tx.update(affiliateProfiles).set({ bankName: changes.affiliateBankName, bankAccountNumber: changes.affiliateBankAccountNumber }).where(eq(affiliateProfiles.userId, user.id));
      await tx.update(lenderOrgs).set({ ...(changes.email ? { contactEmail: changes.email } : {}), ...(changes.phone ? { contactPhone: changes.phone } : {}) }).where(eq(lenderOrgs.ownerUserId, user.id));
      await tx.update(authChallenges).set({ consumedAt: new Date() }).where(eq(authChallenges.id, challenge.id));
      await this.audit.log(user, 'profile.sensitive_update_completed', 'user', user.id, { fields: Object.keys(changes).filter(key => key !== 'sourceDocumentId'), identityReviewRequired: identityChanged, sourceDocumentId: changes.sourceDocumentId ?? null }, tx);
      return { error: null as null };
    });
    if (applied.error === 'expired') throw new UnauthorizedException('That code has expired. Request a new one.');
    if (applied.error === 'code') throw new UnauthorizedException('The code is incorrect or expired. Check the email and try again.');
    if (applied.error === 'duplicate') throw new ConflictException('That email, mobile number or ID is already linked to another account.');
    if (applied.error === 'invalid') throw new BadRequestException('Check the date of birth and identity details.');
    if (applied.error) throw new UnauthorizedException('Your account could not be updated. Sign in again.');
    return { updated: true };
  }
  private origin() {
    const url = new URL(process.env.AUTH_WEB_ORIGIN!);
    if (url.protocol !== 'https:' && url.hostname !== 'localhost') throw new ServiceUnavailableException('Configure a secure sign-in origin');
    return url.origin;
  }
  private payload(dto: IdentitySignupDto) {
    const identity = validateIdentity(dto.identityType, dto.identityNumber);
    return { identityType: dto.identityType, identityNumber: identity.number, accountType: dto.accountType, consentAt: new Date().toISOString() };
  }
  async socialStart(dto: SocialStartDto) {
    if (dto.provider === 'google') await this.launch.assertLive('googleSignIn');
    if (!providerConfiguration()[dto.provider]) throw new ServiceUnavailableException('This sign-in method is awaiting activation.');
    const origin = this.origin();
    return this.startSocial(dto.provider, origin + (dto.provider === 'google' ? '/auth/callback' : '/api/social-callback'), this.payload(dto));
  }

  async googleStart(dto: GoogleStartDto) {
    await this.launch.assertLive('googleSignIn');
    if (dto.intent === 'signup' && dto.consent !== true) {
      throw new BadRequestException('Accept the account terms before signing up.');
    }
    if (!providerConfiguration().google) throw new ServiceUnavailableException('Google sign-in is awaiting activation.');
    const path = dto.client === 'native' ? '/auth/mobile-google' : '/auth/callback';
    return this.startSocial('google', this.origin() + path, {
      flow: 'social-account',
      consentAt: dto.intent === 'signup' ? new Date().toISOString() : null,
    });
  }

  async socialAccountStart(dto: SocialAccountStartDto) {
    await this.launch.assertLive(dto.provider === 'google' ? 'googleSignIn' : 'linkedinSignIn');
    if (dto.intent === 'signup' && dto.consent !== true) throw new BadRequestException('Accept the account terms before signing up.');
    if (!providerConfiguration()[dto.provider]) throw new ServiceUnavailableException(`${dto.provider === 'google' ? 'Google' : 'LinkedIn'} sign-in is awaiting activation.`);
    const origin = this.origin();
    const redirectPath = dto.client === 'native'
      ? dto.provider === 'google' ? '/auth/mobile-google' : '/auth/mobile-linkedin'
      : '/auth/callback';
    return this.startSocial(dto.provider, origin + redirectPath, {
      flow: 'social-account',
      consentAt: dto.intent === 'signup' ? new Date().toISOString() : null,
    });
  }

  private async startSocial(provider: 'google' | 'apple' | 'linkedin', redirectUri: string, context: object) {
    if (!providerConfiguration()[provider]) throw new ServiceUnavailableException('This sign-in method is awaiting activation.');
    const state = nonce(), binding = nonce(), verifier = nonce(), oidcNonce = nonce();
    const payload = { ...context, verifier, oidcNonce, redirectUri };
    await this.db.insert(authChallenges).values({ provider, secretHash: secretHash(state), bindingHash: secretHash(binding), payload: encryptIdentity(JSON.stringify(payload)), expiresAt: new Date(Date.now() + 600000) });
    const clientId = process.env[`${provider.toUpperCase()}_CLIENT_ID`]!;
    const authorizationEndpoint = provider === 'google'
      ? 'https://accounts.google.com/o/oauth2/v2/auth'
      : provider === 'linkedin' ? 'https://www.linkedin.com/oauth/v2/authorization' : 'https://appleid.apple.com/auth/authorize';
    const scope = provider === 'apple' ? 'name email' : 'openid profile email';
    const url = new URL(authorizationEndpoint);
    url.search = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope, state, nonce: oidcNonce }).toString();
    if (provider === 'google' || provider === 'linkedin') {
      url.searchParams.set('code_challenge', createHash('sha256').update(verifier).digest('base64url'));
      url.searchParams.set('code_challenge_method', 'S256');
    } else if (provider === 'apple') {
      url.searchParams.set('response_mode', 'form_post');
    }
    return { url: url.toString(), state, binding };
  }

  async socialFinish(dto: SocialFinishDto) {
    const challenge = await this.db.query.authChallenges.findFirst({ where: and(eq(authChallenges.secretHash, secretHash(dto.state)), isNull(authChallenges.consumedAt), gt(authChallenges.expiresAt, new Date())) });
    if (!challenge || challenge.bindingHash !== secretHash(dto.binding) || !['google', 'apple', 'linkedin'].includes(challenge.provider)) throw new UnauthorizedException('Sign-in session expired or does not belong to this browser');
    const payload = JSON.parse(decryptIdentity(challenge.payload));
    const provider = challenge.provider as 'google' | 'apple' | 'linkedin';
    if (provider === 'google' || provider === 'linkedin') await this.launch.assertLive(provider === 'google' ? 'googleSignIn' : 'linkedinSignIn');
    const clientId = process.env[`${provider.toUpperCase()}_CLIENT_ID`]!;
    const tokenEndpoint = provider === 'google'
      ? 'https://oauth2.googleapis.com/token'
      : provider === 'linkedin' ? 'https://www.linkedin.com/oauth/v2/accessToken' : 'https://appleid.apple.com/auth/token';
    const body = new URLSearchParams({ code: dto.code, grant_type: 'authorization_code', client_id: clientId, client_secret: process.env[`${provider.toUpperCase()}_CLIENT_SECRET`]!, redirect_uri: payload.redirectUri });
    if (provider === 'google' || provider === 'linkedin') body.set('code_verifier', payload.verifier);
    const response = await fetch(tokenEndpoint, { method: 'POST', body, signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new UnauthorizedException('The identity provider could not complete sign-in. Please start again.');
    const token = await response.json() as { id_token?: string };
    if (!token.id_token) throw new UnauthorizedException();
    const { createRemoteJWKSet, jwtVerify } = await loadJose();
    const jwksUrl = provider === 'google' ? 'https://www.googleapis.com/oauth2/v3/certs' : provider === 'linkedin' ? 'https://www.linkedin.com/oauth/openid/jwks' : 'https://appleid.apple.com/auth/keys';
    const issuer = provider === 'google' ? ['https://accounts.google.com', 'accounts.google.com'] : provider === 'linkedin' ? 'https://www.linkedin.com' : 'https://appleid.apple.com';
    const { payload: claims } = await jwtVerify(token.id_token, createRemoteJWKSet(new URL(jwksUrl)), { issuer, audience: clientId, algorithms: ['RS256'] });
    if (claims.nonce !== payload.oidcNonce || !claims.sub) throw new UnauthorizedException('Invalid sign-in response');
    const consumed = await this.db.update(authChallenges).set({ consumedAt: new Date() }).where(and(eq(authChallenges.id, challenge.id), isNull(authChallenges.consumedAt), gt(authChallenges.expiresAt, new Date()))).returning({ id: authChallenges.id });
    if (!consumed.length) throw new UnauthorizedException('Sign-in response has already been used');
    const verified = claims.email_verified === true || claims.email_verified === 'true';
    const email = verified && typeof claims.email === 'string' ? claims.email.trim().toLowerCase() : null;
    const firstName = typeof claims.given_name === 'string' ? claims.given_name.trim().slice(0, 80) : '';
    const lastName = typeof claims.family_name === 'string' ? claims.family_name.trim().slice(0, 80) : '';
    if ((provider === 'google' && ['google-account', 'social-account'].includes(payload.flow)) || (provider === 'linkedin' && payload.flow === 'social-account')) {
      return this.socialAccount(provider, claims.sub, email, firstName, lastName, payload.consentAt);
    }
    if (provider === 'linkedin') throw new UnauthorizedException('LinkedIn sign-in must use the account sign-in flow.');
    return this.account(provider, claims.sub, payload, email, null, firstName, lastName);
  }
  private async socialAccount(provider: 'google' | 'linkedin', subject: string, email: string | null, firstName: string, lastName: string, consentAt: string | null) {
    if (!email) throw new UnauthorizedException(`Use a ${provider === 'google' ? 'Google' : 'LinkedIn'} account with a verified email address.`);
    const user = await this.db.transaction(async tx => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${provider + ':' + subject}))`);
      const link = await tx.query.loginIdentities.findFirst({
        where: and(eq(loginIdentities.provider, provider), eq(loginIdentities.subject, subject)),
      });
      if (link) {
        const existing = await tx.query.users.findFirst({ where: eq(users.id, link.userId) });
        if (!existing || existing.status !== 'ACTIVE' || !existing.roles.includes('CONSUMER')) {
          throw new UnauthorizedException('Social sign-in is available for active personal accounts.');
        }
        return existing;
      }
      const existing = await tx.query.users.findFirst({ where: sql`lower(${users.email}) = ${email}` });
      if (existing) {
        if (!consentAt) return { signupRequired: true as const, signupToken: null, email, firstName, lastName, existingAccount: true as const };
        return { signupRequired: true as const, signupToken: null, email, firstName, lastName, existingAccount: true as const };
      }
      if (!consentAt) {
        const signupToken = nonce();
        await tx.insert(authChallenges).values({ provider: `${provider}_signup`, secretHash: secretHash(signupToken), bindingHash: secretHash(signupToken), payload: encryptIdentity(JSON.stringify({ provider, subject, email, firstName, lastName })), expiresAt: new Date(Date.now() + 10 * 60_000) });
        return { signupRequired: true as const, signupToken, email, firstName, lastName, existingAccount: false as const };
      }
      const [created] = await tx.insert(users).values({
        email, firstName, lastName, roles: ['CONSUMER'],
        profileComplete: Boolean(firstName && lastName),
        referralCode: 'XC' + randomBytes(6).toString('hex').toUpperCase(),
      }).onConflictDoNothing({ target: users.email }).returning();
      if (!created) throw new ConflictException('This email belongs to an existing account. Sign in using your original method.');
      await tx.insert(loginIdentities).values({ userId: created.id, provider, subject });
      await this.audit.log({ id: created.id, email, roles: created.roles }, 'auth.passwordless_registered', 'user', created.id, { provider, consentAt }, tx);
      return created;
    });
    if ('signupRequired' in user) return user;
    return { user: sanitizeUser(user), ...(await this.auth.issueTokens(user)) };
  }

  async completeGoogleSignup(raw: unknown) {
    return this.completeSocialSignupFor('google', raw);
  }

  async completeSocialSignup(raw: SocialAccountSignupDto) {
    const { provider, ...input } = raw;
    return this.completeSocialSignupFor(provider, input);
  }

  private async completeSocialSignupFor(provider: 'google' | 'linkedin', raw: unknown) {
    await this.launch.assertLive(provider === 'google' ? 'googleSignIn' : 'linkedinSignIn');
    const input = z.object({ signupToken: z.string().min(32).max(100), firstName: z.string().trim().min(1).max(80), lastName: z.string().trim().min(1).max(80), phone: z.string().trim().regex(/^(\+27|0)[6-8]\d{8}$/), consent: z.literal(true) }).strict().parse(raw);
    const user = await this.db.transaction(async tx => {
      const [challenge] = await tx.select().from(authChallenges).where(and(eq(authChallenges.provider, `${provider}_signup`), eq(authChallenges.secretHash, secretHash(input.signupToken)), isNull(authChallenges.consumedAt), gt(authChallenges.expiresAt, new Date()))).for('update');
      if (!challenge) throw new UnauthorizedException(`This account setup expired. Start ${provider === 'google' ? 'Google' : 'LinkedIn'} sign-in again.`);
      const payload = JSON.parse(decryptIdentity(challenge.payload)) as { subject: string; email: string; firstName: string; lastName: string };
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${provider + ':' + payload.subject}))`);
      if (await tx.query.loginIdentities.findFirst({ where: and(eq(loginIdentities.provider, provider), eq(loginIdentities.subject, payload.subject)) })) throw new ConflictException(`This ${provider === 'google' ? 'Google' : 'LinkedIn'} account is already linked. Sign in again.`);
      const emailOwner = await tx.query.users.findFirst({ where: sql`lower(${users.email}) = ${payload.email}` });
      if (emailOwner) throw new ConflictException('An account with this email already exists. Sign in with its original method.');
      const [created] = await tx.insert(users).values({ email: payload.email, phone: normalisePhone(input.phone), firstName: input.firstName, lastName: input.lastName, roles: ['CONSUMER'], profileComplete: true, referralCode: 'XC' + randomBytes(6).toString('hex').toUpperCase() }).onConflictDoNothing().returning();
      if (!created) throw new ConflictException('That email or mobile number is already registered. Sign in or use another mobile number.');
      await tx.insert(loginIdentities).values({ userId: created.id, provider, subject: payload.subject });
      await tx.update(authChallenges).set({ consumedAt: new Date() }).where(eq(authChallenges.id, challenge.id));
      await this.audit.log({ id: created.id, email: payload.email, roles: created.roles }, 'auth.social_signup_completed', 'user', created.id, { provider, consent: true, verifiedProviderEmail: true }, tx);
      return created;
    });
    return { user: sanitizeUser(user), ...(await this.auth.issueTokens(user)) };
  }

  async sendOtp(dto: OtpStartDto) {
    if (!providerConfiguration().whatsapp) throw new ServiceUnavailableException('WhatsApp verification will be available once its connection is configured. No code has been sent.');
    const mobile = normalisePhone(dto.mobile), code = String(randomInt(1000000)).padStart(6, '0');
    const [challenge] = await this.db.insert(authChallenges).values({ provider: 'whatsapp', secretHash: secretHash(code + ':' + nonce()), bindingHash: secretHash(code), payload: encryptIdentity(JSON.stringify({ ...this.payload(dto), mobile })), expiresAt: new Date(Date.now() + 300000) }).returning({ id: authChallenges.id });
    const version = process.env.WHATSAPP_API_VERSION!;
    if (!/^v\d+\.\d+$/.test(version)) throw new ServiceUnavailableException('WhatsApp connection configuration is invalid');
    const response = await fetch(`https://graph.facebook.com/${version}/${encodeURIComponent(process.env.WHATSAPP_PHONE_NUMBER_ID!)}/messages`, {
      method: 'POST', headers: { Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', to: mobile.replace('+', ''), type: 'template', template: { name: process.env.WHATSAPP_OTP_TEMPLATE, language: { code: process.env.WHATSAPP_TEMPLATE_LANGUAGE || 'en_US' }, components: [{ type: 'body', parameters: [{ type: 'text', text: code }] }, { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: code }] }] } }), signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) { await this.db.update(authChallenges).set({ consumedAt: new Date() }).where(eq(authChallenges.id, challenge.id)); throw new ServiceUnavailableException('WhatsApp could not send your code. Try again later.'); }
    return { challengeId: challenge.id, expiresInSeconds: 300 };
  }
  async verifyOtp(dto: OtpFinishDto) {
    // Persist each failed attempt before throwing; a rollback must not reset the retry budget.
    const result = await this.db.transaction(async tx => {
      const [c] = await tx.select().from(authChallenges).where(eq(authChallenges.id, dto.challengeId)).for('update');
      if (!c || c.provider !== 'whatsapp' || c.consumedAt || c.expiresAt < new Date() || c.attempts >= 5) return null;
      const ok = c.bindingHash === secretHash(dto.code);
      await tx.update(authChallenges).set({ attempts: c.attempts + 1, consumedAt: ok ? new Date() : null }).where(eq(authChallenges.id, c.id));
      return ok ? JSON.parse(decryptIdentity(c.payload)) : null;
    });
    if (!result) throw new UnauthorizedException('Incorrect, expired or already used code. Request a new code if needed.');
    return this.account('whatsapp', result.mobile, result, null, result.mobile, '', '');
  }
  private async account(provider: string, subject: string, payload: { identityType: 'ID' | 'PASSPORT'; identityNumber: string; accountType: 'CONSUMER' | 'LENDER' | 'AFFILIATE'; consentAt: string }, email: string | null, phone: string | null, firstName: string, lastName: string) {
    const link = await this.db.query.loginIdentities.findFirst({ where: and(eq(loginIdentities.provider, provider), eq(loginIdentities.subject, subject)) });
    const hash = secretHash(payload.identityType + ':' + payload.identityNumber);
    let user = link ? await this.db.query.users.findFirst({ where: eq(users.id, link.userId) }) : null;
    if (user && user.identityHash !== hash) throw new UnauthorizedException('The document does not match this account');
    if (!user) {
      if (await this.db.query.users.findFirst({ where: eq(users.identityHash, hash) })) throw new ConflictException('An account already uses this identity. Sign in with its original method or contact support.');
      if (email && await this.db.query.users.findFirst({ where: eq(users.email, email) })) throw new ConflictException('This email belongs to an existing account. Use its existing sign-in method.');
      if (phone && await this.db.query.users.findFirst({ where: eq(users.phone, phone) })) throw new ConflictException('This mobile number belongs to an existing account. Use its existing sign-in method.');
      user = await this.db.transaction(async tx => {
        const [u] = await tx.insert(users).values({ email, phone, firstName: firstName.slice(0, 80), lastName: lastName.slice(0, 80), profileComplete: false, roles: [payload.accountType], referralCode: 'XC' + randomBytes(6).toString('hex').toUpperCase(), identityType: payload.identityType, identityEncrypted: encryptIdentity(payload.identityNumber), identityHash: hash }).returning();
        await tx.insert(loginIdentities).values({ userId: u.id, provider, subject });
        if (payload.accountType === 'AFFILIATE') await tx.insert(affiliateProfiles).values({ userId: u.id });
        await this.audit.log({ id: u.id, email: u.email ?? '', roles: u.roles }, 'auth.passwordless_registered', 'user', u.id, { provider, consentAt: payload.consentAt }, tx);
        return u;
      });
    }
    if (user.status !== 'ACTIVE') throw new UnauthorizedException('Account unavailable');
    return { user: sanitizeUser(user), ...(await this.auth.issueTokens(user)) };
  }
  async identity(u: AuthUser) {
    const user = await this.db.query.users.findFirst({ where: eq(users.id, u.id) });
    return { identityType: user?.identityType ?? null, identityNumber: user?.identityEncrypted ? decryptIdentity(user.identityEncrypted) : null };
  }
  async prefill(u: AuthUser) {
    if (!providerConfiguration().identity) return { available: false, message: 'Identity data provider is not connected yet. Enter your name to continue.' };
    const identity = await this.identity(u);
    if (!identity.identityNumber) throw new BadRequestException('No identity document is attached to this account');
    const url = new URL(process.env.IDENTITY_PROVIDER_URL!);
    if (url.protocol !== 'https:') throw new ServiceUnavailableException('Identity provider must use HTTPS');
    // This is XTRA-CASH's adapter contract, not a claimed public HANIS API.
    const response = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${process.env.IDENTITY_PROVIDER_API_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ ...identity, purpose: 'profile_prefill', consent: true }), signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new ServiceUnavailableException('Identity profile retrieval is unavailable. You can enter your name instead.');
    const profile = z.object({ firstName: z.string().min(1).max(80), lastName: z.string().min(1).max(80), reference: z.string().min(1).max(200) }).safeParse(await response.json());
    if (!profile.success) throw new ServiceUnavailableException('Identity provider returned an unsupported profile');
    await this.audit.log(u, 'identity.profile_prefill', 'user', u.id, { providerReference: profile.data.reference });
    return { available: true, firstName: profile.data.firstName, lastName: profile.data.lastName };
  }
  async completeProfile(u: AuthUser, dto: CompleteProfileDto) {
    if (!dto.firstName.trim() || !dto.lastName.trim()) throw new BadRequestException('Enter your name and surname');
    if (u.roles.includes('LENDER') && !dto.lenderName?.trim()) throw new BadRequestException('Enter your lending business name');
    const current = await this.db.query.users.findFirst({ where: eq(users.id, u.id) });
    if (!current || current.profileComplete) throw new BadRequestException('Profile is already complete');
    await this.db.transaction(async tx => {
      await tx.update(users).set({ firstName: dto.firstName.trim(), lastName: dto.lastName.trim(), profileComplete: true }).where(eq(users.id, u.id));
      if (u.roles.includes('LENDER')) await tx.insert(lenderOrgs).values({ ownerUserId: u.id, name: dto.lenderName!.trim(), contactEmail: current.email ?? '', contactPhone: current.phone ?? '' }).onConflictDoUpdate({ target: lenderOrgs.ownerUserId, set: { name: dto.lenderName!.trim() } });
      await this.audit.log(u, 'user.profile_completed', 'user', u.id, {}, tx);
    });
    return { ok: true };
  }
}
