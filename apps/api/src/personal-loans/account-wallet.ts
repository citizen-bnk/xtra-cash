import { WALLET_FUNDING_TERMS } from '@xtra/shared';
import { lockBankReference } from './bank-reference';
import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, Header, HttpCode, Inject, Injectable, NotFoundException, Param, Post, Put, Req, ServiceUnavailableException, StreamableFile, UnauthorizedException, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { createHmac, randomUUID, timingSafeEqual } from 'crypto';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { InjectDb } from '../common/db.module';
import type { Db, DbOrTx } from '../db/client';
import { CurrentUser, Public, Roles, type AuthUser } from '../common/auth';
import { AuditService } from '../common/audit.service';
import { Accounts, LedgerService } from '../common/ledger.service';
import { encryptIdentity, decryptIdentity } from '../auth/identity-crypto';
import { parse } from '../payday/payday.dto';
import { LoansService } from '../consumer/loans.service';
import { RequiresLiveFeature } from '../common/launch-controls';
import { platformSettings } from '../db/schema';
import { formatWalletDepositDetails, WALLET_DEPOSIT_SETTINGS_KEY, WALLET_PAYOUT_SETTINGS_KEY, type WalletAccountDetails, type WalletDepositDetails } from '../common/wallet-deposit-settings';
import { FILE_STORAGE } from '../integrations/integrations.module';
import type { FileStorage } from '../integrations/storage';
import { analyzeVaultDocument } from './vault-document-analysis';
import { cloudVisionCredential } from './google-cloud-auth';

import { validateSignature } from '../auth/signature-image';
export { validateSignature } from '../auth/signature-image';
export async function saveAgreementSignature(tx: DbOrTx, agreementId: string, userId: string, digest: string, image: string, saveProfile = false) {
  const encrypted = encryptIdentity(validateSignature(image));
  await tx.execute(sql`INSERT INTO agreement_signatures(agreement_id,user_id,digest,image_encrypted)
    VALUES(${agreementId},${userId},${digest},${encrypted}) ON CONFLICT(agreement_id) DO NOTHING`);
  if(saveProfile) await tx.execute(sql`INSERT INTO user_signatures(user_id,image_encrypted) VALUES(${userId},${encrypted})
    ON CONFLICT(user_id) DO UPDATE SET image_encrypted=excluded.image_encrypted,updated_at=now()`);
}

const proofEmailEvent = z.object({ type: z.literal('email.received'), data: z.object({ email_id: z.uuid(), to: z.array(z.string()), subject: z.string().max(1000) }) });
const proofAttachments = z.object({ data: z.array(z.object({ id: z.uuid(), filename: z.string().max(400), size: z.number().nonnegative(), content_type: z.string(), content_disposition: z.string().nullish(), download_url: z.url() })) });
const proofMimeSignatures: Record<string, string> = { 'application/pdf': '255044462d', 'image/jpeg': 'ffd8ff', 'image/png': '89504e470d0a1a0a' };
const proofLimit = 4 * 1024 * 1024;
const depositBankProofKey = 'wallet.deposit.bankProof';
const bankProofMime = new Map([['application/pdf','%PDF-'],['image/jpeg','\xff\xd8\xff'],['image/png','\x89PNG\r\n\x1a\n']]);

function verifyResend(raw: Buffer | undefined, headers: Record<string, unknown>, secret: string) {
  const id = headers['svix-id'], timestamp = headers['svix-timestamp'], signature = headers['svix-signature'];
  if (!Buffer.isBuffer(raw) || typeof id !== 'string' || typeof timestamp !== 'string' || typeof signature !== 'string' || !/^\d{10}$/.test(timestamp) || Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) throw new UnauthorizedException();
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  if (!secret.startsWith('whsec_') || key.length < 16) throw new ServiceUnavailableException('Wallet proof inbox awaits configuration.');
  const expected = createHmac('sha256', key).update(id + '.' + timestamp + '.').update(raw).digest();
  if (!signature.split(' ').some(value => {
    if (!value.startsWith('v1,')) return false;
    const mac = Buffer.from(value.slice(3), 'base64');
    return mac.length === expected.length && timingSafeEqual(mac, expected);
  })) throw new UnauthorizedException();
}
@Injectable()
export class AccountWalletService {
  constructor(@InjectDb() private db: Db, private ledger: LedgerService, private audit: AuditService, private loans: LoansService, @Inject(FILE_STORAGE) private storage: FileStorage) {}
  async listSignatureAuthorizations(userId:string) {
    return (await this.db.execute(sql`SELECT a.id,a.contract_id,a.side,a.expires_at,c.snapshot->>'version' AS version,
      c.snapshot->>'lenderName' AS lender_name FROM agreement_sign_authorizations a
      JOIN lender_agency_contracts c ON c.id=a.contract_id
      WHERE a.user_id=${userId} AND a.revoked_at IS NULL AND a.consumed_at IS NULL
      AND a.expires_at>now() AND c.superseded_at IS NULL ORDER BY a.created_at DESC`)).rows;
  }
  async revokeSignatureAuthorization(actor:AuthUser,id:string) {
    const row=await this.db.execute(sql`UPDATE agreement_sign_authorizations SET revoked_at=now()
      WHERE id=${id} AND user_id=${actor.id} AND revoked_at IS NULL AND consumed_at IS NULL RETURNING id`);
    if(!row.rows.length)throw new NotFoundException('Active authorization not found.');
    await this.audit.log(actor,'profile.signature_authorization_revoked','agreement_sign_authorization',id,{});
    return {revoked:true};
  }
  async signature(userId: string) {
    const result = await this.db.execute<{ image_encrypted: string }>(sql`SELECT image_encrypted FROM user_signatures WHERE user_id=${userId}`);
    return { signature: result.rows[0] ? decryptIdentity(result.rows[0].image_encrypted) : null };
  }
  signatureSession(actor:AuthUser) {
    const now=Math.floor(Date.now()/1000);
    if(actor.supportSessionId || !actor.sessionId || !actor.authenticatedAt || now-actor.authenticatedAt>300 || actor.authenticatedAt>now+10)
      throw new ForbiddenException('Sign in again to change your saved signature.');
  }
  async removeSignature(actor:AuthUser) {
    this.signatureSession(actor);
    await this.db.transaction(async tx=>{
      await tx.execute(sql`DELETE FROM user_signatures WHERE user_id=${actor.id}`);
      await tx.execute(sql`UPDATE agreement_sign_authorizations SET revoked_at=now() WHERE user_id=${actor.id} AND revoked_at IS NULL AND consumed_at IS NULL`);
      await this.audit.log(actor,'profile.signature_removed','user',actor.id,{},tx);
    });
    return {ok:true};
  }
  async saveSignature(actor: AuthUser, body: unknown) {
    this.signatureSession(actor);
    const input = parse(z.object({ signature: z.string().max(180000) }).strict(), body);
    const image = encryptIdentity(validateSignature(input.signature));
    await this.db.transaction(async tx => {
      await tx.execute(sql`INSERT INTO user_signatures(user_id,image_encrypted) VALUES(${actor.id},${image})
        ON CONFLICT(user_id) DO UPDATE SET image_encrypted=excluded.image_encrypted,updated_at=now()`);
      await this.audit.log(actor,'profile.signature_saved','user',actor.id,{},tx);
    });
    return { ok: true };
  }
  async wallet(actor: AuthUser) {
    const result = await this.db.execute<{ wallet_balance_cents: number; phone: string | null; email: string | null; identity_type: string | null; identity_encrypted: string | null; wallet_account_number: string }>(sql`SELECT wallet_balance_cents,phone,email,identity_type,identity_encrypted,wallet_account_number FROM users WHERE id=${actor.id} AND status='ACTIVE'`);
    if (!result.rows[0]) throw new NotFoundException();
    const deposits = await this.db.execute(sql`SELECT id,amount_cents,reference,proof_reference,status,note,created_at,decided_at,
        EXISTS(SELECT 1 FROM wallet_deposit_proofs p WHERE p.deposit_id=wallet_deposits.id) AS proof_received
      FROM wallet_deposits WHERE user_id=${actor.id} ORDER BY created_at DESC LIMIT 30`);
    const pending = await this.db.execute<{ pending_cents: number }>(sql`SELECT COALESCE(SUM(amount_cents),0)::int AS pending_cents
      FROM wallet_deposits WHERE user_id=${actor.id} AND status='PENDING'`);
    const walletCents = result.rows[0].wallet_balance_cents;
    const pendingCents = Number(pending.rows[0]?.pending_cents ?? 0);
    const profile = result.rows[0];
    let depositReference = profile.phone?.trim() || '';
    let referenceSource = 'Mobile number';
    if (!depositReference && profile.identity_encrypted) {
      try { depositReference = decryptIdentity(profile.identity_encrypted).trim(); referenceSource = profile.identity_type === 'PASSPORT' ? 'Passport number' : 'ID number'; }
      catch { depositReference = ''; }
    }
    if (!depositReference) { depositReference = profile.email?.trim() || profile.wallet_account_number; referenceSource = profile.email?.trim() ? 'Email address' : 'Wallet number'; }
    const bankProof = await this.adminDepositSettings();
    return { walletCents, availableBalanceCents: walletCents, pendingCents, walletBalanceCents: walletCents + pendingCents,
      bankDetails: await this.depositBankDetails(), fundingTerms: WALLET_FUNDING_TERMS, bankProofAvailable: !!bankProof.proof, depositReference, referenceSource,
      proofInbox: process.env.WALLET_DEPOSIT_PROOF_INBOX?.trim() || 'pop@xtra-cash.com', deposits: deposits.rows };
  }
  async depositBankDetails() {
    const [row] = await this.db.select({ value: platformSettings.value }).from(platformSettings)
      .where(eq(platformSettings.key, WALLET_DEPOSIT_SETTINGS_KEY));
    return formatWalletDepositDetails(row?.value) || process.env.WALLET_DEPOSIT_BANK_DETAILS?.trim() || null;
  }
  async adminDepositSettings() {
    const [row] = await this.db.select({ value: platformSettings.value }).from(platformSettings)
      .where(eq(platformSettings.key, WALLET_DEPOSIT_SETTINGS_KEY));
    const [outgoing] = await this.db.select({ value: platformSettings.value }).from(platformSettings)
      .where(eq(platformSettings.key, WALLET_PAYOUT_SETTINGS_KEY));
    const [proof] = await this.db.select({ value: platformSettings.value }).from(platformSettings).where(eq(platformSettings.key, depositBankProofKey));
    const p = proof?.value && typeof proof.value === 'object' ? proof.value as Record<string, unknown> : null;
    return { ...(row?.value && typeof row.value === 'object' ? row.value as WalletDepositDetails : {}),
      outgoing: outgoing?.value && typeof outgoing.value === 'object' ? outgoing.value as WalletAccountDetails : null,
      proof: p ? { name: p.originalName, mimeType: p.mimeType, uploadedAt: p.uploadedAt, status: p.status,
        summary: p.summary, extracted: p.extracted, confidenceBps: p.confidenceBps, url: '/admin/wallet/deposit-settings/proof' } : null };
  }
  async uploadDepositBankProof(actor: AuthUser, file?: Express.Multer.File) {
    if (!actor.roles.includes('SUPER_ADMIN') || actor.supportSessionId) throw new ForbiddenException();
    if (!file || file.size < 8 || file.size > proofLimit) throw new BadRequestException('Upload a bank confirmation PDF, JPG or PNG up to 4 MB.');
    const signature = bankProofMime.get(file.mimetype);
    if (!signature || !file.buffer.subarray(0, Buffer.byteLength(signature)).equals(Buffer.from(signature, 'binary')))
      throw new BadRequestException('The file content does not match a supported bank confirmation format.');
    const storageKey = await this.storage.put(file.buffer, file.originalname.replace(/[\x00-\x1f\x7f/\\]/g, '_').slice(0, 200) || 'bank-confirmation');
    let analysis: { summary: string; fields: Record<string, unknown>; confidenceBps: number } | null = null;
    let status = 'NEEDS_REVIEW';
    try {
      const credential = await cloudVisionCredential();
      if (credential) {
        const result = await analyzeVaultDocument(credential, 'BANK_CONFIRMATION', file.mimetype, file.buffer);
        analysis = result.extraction;
        status = 'EXTRACTED_REVIEW_REQUIRED';
      }
    } catch {
      status = 'NEEDS_REVIEW';
    }
    const extracted = analysis?.fields ?? null;
    const candidate = extracted ? {
      bankName: typeof extracted.bankName === 'string' ? extracted.bankName : '',
      accountName: typeof extracted.accountHolder === 'string' ? extracted.accountHolder : '',
      accountNumber: typeof extracted.accountNumber === 'string' ? extracted.accountNumber : '',
      branchCode: typeof extracted.branchCode === 'string' ? extracted.branchCode : '',
    } : null;
    const proof = { storageKey, originalName: file.originalname.replace(/[\x00-\x1f\x7f]/g, '').slice(0, 200), mimeType: file.mimetype,
      uploadedAt: new Date().toISOString(), status, summary: analysis?.summary ?? 'File retained securely. Automatic text extraction is unavailable; enter details manually and compare with this proof.',
      extracted, confidenceBps: analysis?.confidenceBps ?? 0 };
    await this.db.insert(platformSettings).values({ key: depositBankProofKey, value: proof })
      .onConflictDoUpdate({ target: platformSettings.key, set: { value: proof, updatedAt: new Date() } });
    await this.audit.log(actor, 'wallet.deposit_bank_proof_uploaded', 'platform_setting', depositBankProofKey,
      { name: proof.originalName, mimeType: file.mimetype, status, confidenceBps: proof.confidenceBps });
    return { status, proof: { name: proof.originalName, mimeType: proof.mimeType, uploadedAt: proof.uploadedAt,
      status, summary: proof.summary, extracted, confidenceBps: proof.confidenceBps, url: '/admin/wallet/deposit-settings/proof' },
      suggestedDetails: candidate };
  }
  async depositBankProofFile(actor: AuthUser) {
    if (actor.supportSessionId) throw new ForbiddenException();
    if (!actor.roles.some(role => ['ADMIN','SUPER_ADMIN','CONSUMER','LENDER','AFFILIATE','SALES_REP'].includes(role))) throw new ForbiddenException();
    const [row] = await this.db.select({ value: platformSettings.value }).from(platformSettings).where(eq(platformSettings.key, depositBankProofKey));
    const proof = row?.value && typeof row.value === 'object' ? row.value as Record<string, unknown> : null;
    if (!proof || typeof proof.storageKey !== 'string' || typeof proof.originalName !== 'string' || typeof proof.mimeType !== 'string') throw new NotFoundException('Bank proof is not available.');
    const content = await this.storage.get(proof.storageKey);
    return new StreamableFile(content, { type: proof.mimeType, disposition: `attachment; filename*=UTF-8''${encodeURIComponent(proof.originalName)}` });
  }
  async saveDepositSettings(actor: AuthUser, body: unknown) {
    if (!actor.roles.includes('SUPER_ADMIN') || actor.supportSessionId) throw new ForbiddenException();
    const input = parse(z.object({
      bankName: z.string().trim().min(2).max(100),
      accountName: z.string().trim().min(2).max(120),
      accountNumber: z.string().trim().min(6).max(24).regex(/^[A-Za-z0-9 -]+$/),
      branchCode: z.string().trim().min(3).max(12).regex(/^[A-Za-z0-9 -]+$/),
      referenceInstructions: z.string().trim().max(200).default('Use your unique XTRA-CASH deposit reference.'),
    }).strict(), body);
    await this.db.insert(platformSettings).values({ key: WALLET_DEPOSIT_SETTINGS_KEY, value: input })
      .onConflictDoUpdate({ target: platformSettings.key, set: { value: input, updatedAt: new Date() } });
    await this.audit.log(actor, 'wallet.deposit_bank_details.updated', 'platform_setting', WALLET_DEPOSIT_SETTINGS_KEY, {
      bankName: input.bankName, accountName: input.accountName, accountNumberLast4: input.accountNumber.replace(/\D/g, '').slice(-4),
      branchCode: input.branchCode,
    });
    return { details: input, configured: true };
  }
  async savePayoutSettings(actor: AuthUser, body: unknown) {
    if (!actor.roles.includes('SUPER_ADMIN') || actor.supportSessionId) throw new ForbiddenException();
    const input = parse(z.object({
      bankName: z.string().trim().min(2).max(100),
      accountName: z.string().trim().min(2).max(120),
      accountNumber: z.string().trim().min(6).max(24).regex(/^[A-Za-z0-9 -]+$/),
      branchCode: z.string().trim().min(3).max(12).regex(/^[A-Za-z0-9 -]+$/),
    }).strict(), body);
    await this.db.insert(platformSettings).values({ key: WALLET_PAYOUT_SETTINGS_KEY, value: input })
      .onConflictDoUpdate({ target: platformSettings.key, set: { value: input, updatedAt: new Date() } });
    await this.audit.log(actor, 'wallet.payout_bank_details.updated', 'platform_setting', WALLET_PAYOUT_SETTINGS_KEY, {
      bankName: input.bankName, accountName: input.accountName, accountNumberLast4: input.accountNumber.replace(/\D/g, '').slice(-4), branchCode: input.branchCode,
    });
    return { details: input, configured: true };
  }
  async requestDeposit(actor: AuthUser, body: unknown) {
    const input = parse(z.object({ amountCents: z.number().int().min(100).max(10000000),
      clientKey: z.string().min(8).max(100), termsAccepted: z.boolean().optional(),
      termsVersion: z.string().max(50).optional() }).strict(), body);
    if (!input.termsAccepted || input.termsVersion !== WALLET_FUNDING_TERMS.version) {
      throw new BadRequestException('Review and accept the current wallet funding terms. If the terms are missing, update the app and try again.');
    }
    const bankDetails = await this.depositBankDetails();
    if (!bankDetails) throw new BadRequestException('XTRA-CASH is setting up its deposit account. Please try again later.');
    const result = await this.db.transaction(async tx => {
      const owner = await tx.execute<{ phone: string | null; email: string | null; identity_type: string | null; identity_encrypted: string | null; wallet_account_number: string }>(sql`SELECT phone,email,identity_type,identity_encrypted,wallet_account_number FROM users WHERE id=${actor.id} AND status='ACTIVE' FOR UPDATE`);
      const profile = owner.rows[0];
      if (!profile) throw new NotFoundException();
      const existing = await tx.execute<{ amount_cents: number; requested_amount_cents: number | null; id: string; reference: string; proof_reference: string; status: string }>(sql`SELECT * FROM wallet_deposits WHERE user_id=${actor.id} AND client_key=${input.clientKey}`);
      if (existing.rows[0]) {
        if ((existing.rows[0].requested_amount_cents ?? existing.rows[0].amount_cents) !== input.amountCents) throw new ConflictException('This request has a different amount. Start a new deposit.');
        return existing.rows[0];
      }
      const previous = await tx.execute<{ id: string; amount_cents: number }>(sql`SELECT id,amount_cents FROM wallet_deposits WHERE user_id=${actor.id} AND status='PENDING' ORDER BY created_at FOR UPDATE`);
      const previousCents = previous.rows.reduce((sum, item) => sum + Number(item.amount_cents), 0);
      const totalCents = previousCents + input.amountCents;
      if (totalCents > 10000000) throw new BadRequestException('The combined deposit total exceeds the current wallet funding limit.');
      let reference = profile.phone?.trim() || '';
      if (!reference && profile.identity_encrypted) { try { reference = decryptIdentity(profile.identity_encrypted).trim(); } catch { reference = ''; } }
      reference ||= profile.email?.trim() || profile.wallet_account_number;
      const id = randomUUID();
      const proofReference = 'XCPOP' + id.replace(/-/g, '').slice(0, 10).toUpperCase();
      await this.audit.log(actor, 'policy.accepted', 'policy', 'wallet-funding-terms', {
        version: input.termsVersion, accepted: input.termsAccepted, depositRequestId: id,
      }, tx);
      const result = await tx.execute(sql`INSERT INTO wallet_deposits(id,user_id,amount_cents,requested_amount_cents,client_key,reference,proof_reference)
        VALUES(${id},${actor.id},${totalCents},${input.amountCents},${input.clientKey},${reference},${proofReference})
        ON CONFLICT(user_id,client_key) DO UPDATE SET client_key=excluded.client_key
        RETURNING *`);
      const deposit = result.rows[0] as { id: string; amount_cents: number; requested_amount_cents: number };
      if (deposit.requested_amount_cents !== input.amountCents) throw new ConflictException('This request has a different amount. Start a new deposit.');
      if (deposit.id !== id) return deposit;
      if (previous.rows.length) {
        const previousIds = previous.rows.map(row => row.id);
        await tx.execute(sql`UPDATE wallet_deposits SET status='SUPERSEDED',superseded_by=${id}
          WHERE user_id=${actor.id} AND id IN (${sql.join(previousIds.map(previousId => sql`${previousId}`), sql`, `)}) AND status='PENDING'`);
      }
      await this.audit.log(actor,'wallet.deposit_requested','wallet_deposit',id,{
        amountCents:totalCents, requestedAmountCents:input.amountCents, previousPendingCents:previousCents,
        consolidatedRequestIds:previous.rows.map(row => row.id), reference,
      },tx);
      await tx.execute(sql`INSERT INTO activity_notifications(user_id,event_key,title,body,path,cta,owner)
        VALUES(${actor.id},${'wallet-deposit-request:' + id},'Wallet deposit invoice ready',
          ${'Your deposit request is ready. EFT using your account reference, then email proof to ' + (process.env.WALLET_DEPOSIT_PROOF_INBOX?.trim() || 'pop@xtra-cash.com') + ' with subject ' + proofReference + '. Funds stay pending until the bank transfer is confirmed; this may take up to 24 hours.'},
          '/app/wallet','View invoice','Applicant') ON CONFLICT DO NOTHING`);
      return result.rows[0];
    });
    return result;
  }

  async receiveDepositProofEmail(raw: Buffer | undefined, headers: Record<string, unknown>, payload: unknown) {
    const inbox = (process.env.WALLET_DEPOSIT_PROOF_INBOX?.trim() || 'pop@xtra-cash.com').toLowerCase();
    const secret = process.env.WALLET_DEPOSIT_PROOF_WEBHOOK_SECRET || process.env.DISBURSEMENT_PROOF_WEBHOOK_SECRET;
    const apiKey = process.env.WALLET_DEPOSIT_PROOF_RESEND_KEY || process.env.DISBURSEMENT_PROOF_RESEND_KEY;
    if (!secret || !apiKey) throw new ServiceUnavailableException('Wallet proof inbox awaits configuration.');
    verifyResend(raw, headers, secret);
    const event = proofEmailEvent.safeParse(payload);
    if (!event.success || !event.data.data.to.some(value => value.trim().toLowerCase() === inbox)) return { attached: 0 };
    const { email_id: emailId, subject } = event.data.data;
    const refs = [...new Set(subject.toUpperCase().match(/\bXCPOP[A-F0-9]{10}\b/g) ?? [])];
    if (refs.length !== 1) return { attached: 0, reason: 'ONE_DEPOSIT_PROOF_REFERENCE_REQUIRED' };
    const match = await this.db.execute<{ id: string; user_id: string; status: string }>(sql`SELECT id,user_id,status FROM wallet_deposits WHERE proof_reference=${refs[0]} LIMIT 2`);
    if (match.rows.length !== 1 || match.rows[0]!.status !== 'PENDING') return { attached: 0, reason: 'PENDING_DEPOSIT_NOT_FOUND' };
    const response = await fetch(`https://api.resend.com/emails/receiving/${emailId}/attachments`, { headers: { authorization: 'Bearer ' + apiKey }, redirect: 'error', signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new ServiceUnavailableException('Wallet proof attachment listing unavailable.');
    const attachments = proofAttachments.parse(await response.json());
    let attached = 0;
    for (const item of attachments.data.filter(file => Object.hasOwn(proofMimeSignatures, file.content_type) && file.size <= proofLimit && file.content_disposition !== 'inline').slice(0, 3)) {
      const sourceId = `resend:${emailId}:${item.id}`;
      const old = await this.db.execute(sql`SELECT 1 FROM wallet_deposit_proofs WHERE source_id=${sourceId}`);
      if (old.rows.length) continue;
      const url = new URL(item.download_url);
      if (url.origin !== 'https://cdn.resend.app' || url.username || url.password) continue;
      const download = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(10000) });
      if (!download.ok || !download.body) throw new ServiceUnavailableException('Wallet proof attachment unavailable.');
      const reader = download.body.getReader(), chunks: Buffer[] = [];
      let size = 0;
      for (;;) {
        const part = await reader.read(); if (part.done) break;
        size += part.value.length; if (size > proofLimit) { await reader.cancel(); break; }
        chunks.push(Buffer.from(part.value));
      }
      if (size > proofLimit) continue;
      const bytes = Buffer.concat(chunks);
      if (!bytes.length || !bytes.toString('hex', 0, 8).startsWith(proofMimeSignatures[item.content_type]!)) continue;
      const key = await this.storage.put(bytes, item.filename.replace(/[\x00-\x1f\x7f/\\]/g, '_').slice(0, 200) || 'wallet-deposit-proof');
      const proofId = randomUUID();
      const inserted = await this.db.execute(sql`INSERT INTO wallet_deposit_proofs(id,deposit_id,storage_key,name,content_type,source,source_id)
        VALUES(${proofId},${match.rows[0]!.id},${key},${item.filename.slice(0, 200)},${item.content_type},'EMAIL',${sourceId})
        ON CONFLICT(source_id) DO NOTHING RETURNING id`);
      if (!inserted.rows.length) continue;
      attached++;
      await this.db.execute(sql`INSERT INTO activity_notifications(user_id,event_key,title,body,path,cta,owner)
        VALUES(${match.rows[0]!.user_id},${'wallet-deposit-proof:' + match.rows[0]!.id},'Payment proof received',
          'We received your payment proof. The deposit stays pending until the bank transfer is confirmed; this may take up to 24 hours.',
          '/app/wallet','View wallet','Applicant') ON CONFLICT DO NOTHING`);
      await this.audit.log(null, 'wallet.deposit_proof_received', 'wallet_deposit', match.rows[0]!.id, { proofId, source: 'EMAIL' });
    }
    return { attached };
  }

  async depositProofs(actor: AuthUser, id: string) {
    if (!actor.roles.some(role => role === 'ADMIN' || role === 'SUPER_ADMIN')) throw new ForbiddenException();
    const result = await this.db.execute(sql`SELECT id,name,content_type,source,created_at FROM wallet_deposit_proofs WHERE deposit_id=${id} ORDER BY created_at DESC`);
    return result.rows;
  }
  async depositProofFile(actor: AuthUser, depositId: string, proofId: string) {
    if (!actor.roles.some(role => role === 'ADMIN' || role === 'SUPER_ADMIN')) throw new ForbiddenException();
    const result = await this.db.execute<{ name: string; storage_key: string }>(sql`SELECT name,storage_key FROM wallet_deposit_proofs WHERE id=${proofId} AND deposit_id=${depositId}`);
    if (!result.rows[0]) throw new NotFoundException();
    const content = await this.storage.get(result.rows[0].storage_key);
    return new StreamableFile(content, { type: 'application/octet-stream', disposition: `attachment; filename*=UTF-8''${encodeURIComponent(result.rows[0].name)}` });
  }
  async creditSettledDeposit(actor: AuthUser, userId: string, body: unknown) {
    if (!actor.roles.includes('SUPER_ADMIN') || actor.supportSessionId) throw new ForbiddenException();
    if (actor.id === userId) throw new BadRequestException('Another super admin must credit your wallet.');
    const input = parse(z.object({
      amountCents: z.number().int().min(100).max(10000000),
      bankReference: z.string().trim().min(3).max(150),
      note: z.string().trim().min(3).max(1000),
      confirmed: z.literal(true),
    }).strict(), body);

    const result = await this.db.transaction(async tx => {
      await this.ensureDepositReference(tx,input.bankReference);
      const target = await tx.execute<{wallet_balance_cents: number}>(sql`
        SELECT wallet_balance_cents FROM users
        WHERE id=${userId} AND status='ACTIVE' AND 'CONSUMER'=ANY(roles) FOR UPDATE`);
      if (!target.rows[0]) throw new NotFoundException('An active customer wallet is required.');

      const id = randomUUID();
      const reference = 'XCW' + id.replace(/-/g,'').slice(0,12).toUpperCase();
      const inserted = await tx.execute(sql`
        INSERT INTO wallet_deposits(id,user_id,amount_cents,requested_amount_cents,client_key,reference,proof_reference,status,bank_reference,note,decided_by,decided_at)
        VALUES(${id},${userId},${input.amountCents},${input.amountCents},${'staff-credit:' + id},${reference},${'XCPOP' + id.replace(/-/g,'').toUpperCase()},'CONFIRMED',${input.bankReference},${input.note},${actor.id},now())
        ON CONFLICT(bank_reference) DO NOTHING RETURNING id`);
      if (!inserted.rows.length) {
        const existing = await tx.execute<{
          reference: string; user_id: string; amount_cents: number; client_key: string; decided_by: string | null;
        }>(sql`
          SELECT reference,user_id,amount_cents,client_key,decided_by
          FROM wallet_deposits WHERE bank_reference=${input.bankReference}`);
        const prior = existing.rows[0];
        if (prior?.client_key.startsWith('staff-credit:') && prior.user_id === userId
          && prior.amount_cents === input.amountCents && prior.decided_by === actor.id)
          return { reference: prior.reference, walletCents: target.rows[0].wallet_balance_cents };
        throw new ConflictException('This bank transaction has already been recorded.');
      }

      const walletCents = await this.creditBalance(tx, userId, input.amountCents, id);
      await this.audit.log(actor,'wallet.deposit_credited_by_super_admin','wallet_deposit',id,
        {userId,amountCents:input.amountCents,bankReference:input.bankReference,note:input.note},tx);
      await tx.execute(sql`
        INSERT INTO activity_notifications(user_id,event_key,title,body,path,cta,owner)
        VALUES(${userId},${'wallet-deposit:' + id + ':CONFIRMED'},'Wallet top-up confirmed',
          'Your confirmed deposit is available in your wallet.','/app/wallet','View wallet','Applicant')
        ON CONFLICT DO NOTHING`);
      return { reference, walletCents };
    });
    await this.loans.collectWalletArrearsOnCredit(userId);
    return result;
  }

  private async ensureDepositReference(tx: DbOrTx, reference: string) {
    await lockBankReference(tx,reference);
    const paid=await tx.execute(sql`SELECT 1 FROM external_loan_payments WHERE bank_reference=${reference.toUpperCase()} LIMIT 1`);
    if(paid.rows.length)throw new ConflictException('This reference is already recorded on a loan disbursement.');
  }

  private async creditBalance(tx: DbOrTx, userId: string, amountCents: number, depositId: string) {
    const updated = await tx.execute<{wallet_balance_cents: number}>(sql`
      UPDATE users SET wallet_balance_cents=wallet_balance_cents+${amountCents}
      WHERE id=${userId} AND status='ACTIVE' RETURNING wallet_balance_cents`);
    if (!updated.rows[0]) throw new BadRequestException('The customer account is unavailable.');
    await this.ledger.post(tx,{type:'wallet_deposit_confirmed',refType:'wallet_deposit',refId:depositId},[
      {account:Accounts.bank,amountCents},
      {account:Accounts.consumerWallet(userId),amountCents:-amountCents},
    ]);
    return updated.rows[0].wallet_balance_cents;
  }

  async deposits() {
    const rows = await this.db.execute(sql`SELECT d.*,u.first_name,u.last_name,
      (SELECT count(*)::int FROM wallet_deposit_proofs p WHERE p.deposit_id=d.id) AS proof_count
      FROM wallet_deposits d JOIN users u ON u.id=d.user_id
      ORDER BY (d.status='PENDING') DESC,d.created_at DESC LIMIT 100`);
    return rows.rows;
  }
  async decide(actor: AuthUser, id: string, body: unknown) {
    const input = parse(z.object({ action: z.enum(['CONFIRM','REJECT']), note: z.string().trim().min(3).max(1000),
      bankReference: z.string().trim().min(3).max(150).optional() }).strict(),body);
    if (input.action === 'CONFIRM' && !input.bankReference) throw new BadRequestException('Enter the unique transaction reference from the bank statement.');
    const result = await this.db.transaction(async tx => {
      if (input.action==='CONFIRM') await this.ensureDepositReference(tx,input.bankReference!);
      const result = await tx.execute<{ status:string; user_id:string; amount_cents:number; bank_reference:string|null }>(
        sql`SELECT * FROM wallet_deposits WHERE id=${id} FOR UPDATE`);
      const row = result.rows[0];
      if (!row) throw new NotFoundException();
      if (row.user_id === actor.id) throw new BadRequestException('Another administrator must confirm your deposit.');
      const target = input.action === 'CONFIRM' ? 'CONFIRMED' : 'REJECTED';
      if (row.status === target && (target !== 'CONFIRMED' || row.bank_reference === input.bankReference)) return { ok:true };
      if (row.status !== 'PENDING') throw new ConflictException('This deposit already has a decision.');
      await tx.execute(sql`UPDATE wallet_deposits SET status=${target},bank_reference=${input.bankReference ?? null},
        note=${input.note},decided_by=${actor.id},decided_at=now() WHERE id=${id}`);
      if (target === 'CONFIRMED') await this.creditBalance(tx, row.user_id, row.amount_cents, id);
      await this.audit.log(actor,'wallet.deposit_'+target.toLowerCase(),'wallet_deposit',id,
        {amountCents:row.amount_cents,bankReference:input.bankReference,note:input.note},tx);
      return {ok:true};
    }).catch(error => {
      if ((error.cause?.code ?? error.code) === '23505') throw new ConflictException('This bank transaction has already been used for a deposit.');
      throw error;
    });
    if (input.action === 'CONFIRM') await this.loans.collectWalletArrearsOnCredit((await this.db.execute<{user_id:string}>(sql`SELECT user_id FROM wallet_deposits WHERE id=${id}`)).rows[0]!.user_id);
    return result;
  }

  async processProofWebhook(raw: Buffer | undefined, headers: Record<string, unknown>, payload: unknown) {
    return this.receiveDepositProofEmail(raw, headers, payload);
  }
}
@Controller('me')
export class AccountWalletController {
  constructor(private service: AccountWalletService) {}
  @Get('signature/authorizations') @Header('Cache-Control','private, no-store')
  async signatureAuthorizations(@CurrentUser() actor:AuthUser) {
    this.service.signatureSession(actor);
    const result=await this.service.listSignatureAuthorizations(actor.id);
    return result;
  }
  @Delete('signature/authorizations/:id')
  revokeSignatureAuthorization(@CurrentUser() actor:AuthUser,@Param('id') id:string){
    this.service.signatureSession(actor);
    return this.service.revokeSignatureAuthorization(actor,id);
  }
  @Get('signature') @Header('Cache-Control','private, no-store') signature(@CurrentUser() actor: AuthUser) {
    this.service.signatureSession(actor);
    return this.service.signature(actor.id);
  }
  @Delete('signature') removeSignature(@CurrentUser() actor:AuthUser) { return this.service.removeSignature(actor); }
  @Put('signature') saveSignature(@CurrentUser() actor: AuthUser,@Body() body:unknown) { return this.service.saveSignature(actor,body); }
  @Get('wallet/deposits') wallet(@CurrentUser() actor:AuthUser) { return this.service.wallet(actor); }
  @RequiresLiveFeature('walletTopups') @Post('wallet/deposits') request(@CurrentUser() actor:AuthUser,@Body() body:unknown) { return this.service.requestDeposit(actor,body); }
}
@Controller('money/wallet/deposits') @Roles('ADMIN','SUPER_ADMIN')
export class WalletDepositAdminController {
  constructor(private service:AccountWalletService) {}
  @Get() list() { return this.service.deposits(); }
  @Get(':id/proofs') @Header('Cache-Control','private,no-store') proofs(@CurrentUser() actor: AuthUser,@Param('id') id: string) { return this.service.depositProofs(actor,id); }
  @Get(':id/proofs/:proofId') @Header('Cache-Control','private,no-store') @Header('X-Content-Type-Options','nosniff')
  proofFile(@CurrentUser() actor: AuthUser,@Param('id') id: string,@Param('proofId') proofId: string) { return this.service.depositProofFile(actor,id,proofId); }
  @Roles('SUPER_ADMIN') @Post('credit/:userId')
  credit(@CurrentUser() actor: AuthUser,@Param('userId') userId: string,@Body() body: unknown) {
    return this.service.creditSettledDeposit(actor,userId,body);
  }
  @Post(':id/decision') decide(@CurrentUser() actor:AuthUser,@Param('id') id:string,@Body() body:unknown) { return this.service.decide(actor,id,body); }
}

@Controller('wallet-deposit-proof')
export class WalletDepositProofWebhookController {
  constructor(private service: AccountWalletService) {}
  @Public() @Post('inbound/email') @HttpCode(200)
  receive(@Req() request: { rawBody?: Buffer; headers: Record<string, unknown>; body: unknown }) {
    return this.service.processProofWebhook(request.rawBody, request.headers, request.body);
  }
}

@Controller('admin/wallet/deposit-settings') @Roles('SUPER_ADMIN')
export class WalletDepositSettingsController {
  constructor(private service: AccountWalletService) {}
  @Get() get() { return this.service.adminDepositSettings(); }
  @Put() save(@CurrentUser() actor: AuthUser, @Body() body: unknown) { return this.service.saveDepositSettings(actor, body); }
  @Put('outgoing') saveOutgoing(@CurrentUser() actor: AuthUser, @Body() body: unknown) { return this.service.savePayoutSettings(actor, body); }
  @Post('proof') @UseInterceptors(FileInterceptor('file', { limits: { fileSize: proofLimit, files: 1 } }))
  uploadProof(@CurrentUser() actor: AuthUser, @UploadedFile() file?: Express.Multer.File) { return this.service.uploadDepositBankProof(actor, file); }
  @Get('proof') @Header('Cache-Control', 'private, no-store') @Header('X-Content-Type-Options', 'nosniff')
  proof(@CurrentUser() actor: AuthUser) { return this.service.depositBankProofFile(actor); }
}
@Controller('me/wallet/deposit-bank-proof')
export class CustomerDepositBankProofController {
  constructor(private service: AccountWalletService) {}
  @Get() @Header('Cache-Control', 'private, no-store') @Header('X-Content-Type-Options', 'nosniff')
  get(@CurrentUser() actor: AuthUser) { return this.service.depositBankProofFile(actor); }
}
