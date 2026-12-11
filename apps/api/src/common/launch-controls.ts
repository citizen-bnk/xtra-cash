import {
  BadRequestException, Body, CanActivate, ConflictException, Controller, ExecutionContext,
  ForbiddenException, Get, Header, Injectable, Param, Put, ServiceUnavailableException, SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { LAUNCH_FEATURES, LAUNCH_MODES, type LaunchFeature, type LaunchMode, type LaunchRecord } from '@xtra/shared';
import { Db } from '../db/client';
import { platformSettings } from '../db/schema';
import { AuditService } from './audit.service';
import { CurrentUser, Public, Roles, type AuthUser } from './auth';
import { InjectDb } from './db.module';
import { formatWalletDepositDetails, WALLET_DEPOSIT_SETTINGS_KEY } from './wallet-deposit-settings';

const FEATURE = Symbol('launch-feature');
export const RequiresLiveFeature = (feature: LaunchFeature) => SetMetadata(FEATURE, feature);
const features = Object.keys(LAUNCH_FEATURES) as LaunchFeature[];
const keyFor = (feature: LaunchFeature) => 'launch.' + feature;
const modeSchema = z.enum(LAUNCH_MODES);
const reasonCodeSchema = z.enum(['LAUNCH_READY', 'MAINTENANCE', 'PARTNER_DEPENDENCY', 'COMPLIANCE_REVIEW', 'NOT_LAUNCHED', 'RETIRED']);
const reasonLabels = {
  LAUNCH_READY: 'Ready for launch', MAINTENANCE: 'Maintenance or service issue',
  PARTNER_DEPENDENCY: 'Waiting for a partner connection', COMPLIANCE_REVIEW: 'Compliance or policy review',
  NOT_LAUNCHED: 'Not launched yet', RETIRED: 'Feature retired',
} as const;
const changeSchema = z.object({
  mode: modeSchema,
  expectedMode: modeSchema,
  expectedChangedAt: z.string().datetime().nullable(),
  reasonCode: reasonCodeSchema,
}).strict();

function readMode(feature: LaunchFeature, value: unknown, walletTopupsConfigured = false): LaunchMode {
  if (value === undefined) return feature === 'bnplPurchases' ? 'OFF'
    : feature === 'wholesaleLending' || feature === 'investmentProducts' ? 'HIDDEN'
    : feature === 'billPayments' || feature === 'voucherHub' || feature === 'walletTransfers' || (feature === 'walletTopups' && !walletTopupsConfigured) ? 'OFF' : 'LIVE';
  const stored = modeSchema.safeParse(value);
  if (!stored.success) throw new ServiceUnavailableException('Feature availability could not be verified.');
  return feature === 'walletTopups' && !walletTopupsConfigured && stored.data === 'LIVE' ? 'OFF' : stored.data;
}

@Injectable()
export class LaunchControlsService {
  constructor(@InjectDb() private readonly db: Db, private readonly audit: AuditService) {}

  async list(): Promise<LaunchRecord[]> {
    const rows = await this.db.select().from(platformSettings).where(inArray(platformSettings.key, [...features.map(keyFor), WALLET_DEPOSIT_SETTINGS_KEY]));
    const byKey = new Map(rows.map(row => [row.key, row]));
    const walletTopupsConfigured = !!(formatWalletDepositDetails(byKey.get(WALLET_DEPOSIT_SETTINGS_KEY)?.value) || process.env.WALLET_DEPOSIT_BANK_DETAILS?.trim());
    return features.map(feature => {
      const row = byKey.get(keyFor(feature));
      return { feature, mode: readMode(feature, row?.value, walletTopupsConfigured), changedAt: row?.updatedAt.toISOString() ?? null };
    });
  }

  async assertLive(feature: LaunchFeature) {
    const [row] = await this.db.select({ value: platformSettings.value })
      .from(platformSettings).where(eq(platformSettings.key, keyFor(feature)));
    const [depositSettings] = feature === 'walletTopups'
      ? await this.db.select({ value: platformSettings.value }).from(platformSettings).where(eq(platformSettings.key, WALLET_DEPOSIT_SETTINGS_KEY))
      : [undefined];
    const walletTopupsConfigured = !!(formatWalletDepositDetails(depositSettings?.value) || process.env.WALLET_DEPOSIT_BANK_DETAILS?.trim());
    const mode = readMode(feature, row?.value, walletTopupsConfigured);
    const label = LAUNCH_FEATURES[feature].label;
    if (mode === 'MAINTENANCE') throw new ServiceUnavailableException(label + ' is temporarily unavailable. Try again later.');
    if (mode === 'OFF') throw new ServiceUnavailableException(label + ' is coming soon.');
    if (mode === 'HIDDEN') throw new ServiceUnavailableException(label + ' is not available.');
  }

  async change(actor: AuthUser, feature: LaunchFeature, input: z.infer<typeof changeSchema>): Promise<LaunchRecord> {
    if (!actor.roles.includes('SUPER_ADMIN') || actor.supportSessionId) throw new ForbiddenException();
    const key = keyFor(feature);
    if (feature === 'walletTopups' && input.mode === 'LIVE') {
      const [depositSettings] = await this.db.select({ value: platformSettings.value }).from(platformSettings).where(eq(platformSettings.key, WALLET_DEPOSIT_SETTINGS_KEY));
      if (!formatWalletDepositDetails(depositSettings?.value) && !process.env.WALLET_DEPOSIT_BANK_DETAILS?.trim()) {
        throw new BadRequestException('Set the XTRA-CASH deposit account before enabling wallet top-ups.');
      }
    }
    return this.db.transaction(async tx => {
      const [depositSettings] = feature === 'walletTopups'
        ? await tx.select({ value: platformSettings.value }).from(platformSettings).where(eq(platformSettings.key, WALLET_DEPOSIT_SETTINGS_KEY))
        : [undefined];
      const walletTopupsConfigured = !!(formatWalletDepositDetails(depositSettings?.value) || process.env.WALLET_DEPOSIT_BANK_DETAILS?.trim());
      const [initial] = await tx.insert(platformSettings).values({ key, value: readMode(feature, undefined, walletTopupsConfigured) })
        .onConflictDoNothing({ target: platformSettings.key }).returning({ key: platformSettings.key });
      const [current] = await tx.select().from(platformSettings).where(eq(platformSettings.key, key)).for('update');
      const previous = readMode(feature, current.value, walletTopupsConfigured);
      const changedAt = initial ? null : current.updatedAt.toISOString();
      if (previous !== input.expectedMode || changedAt !== input.expectedChangedAt) {
        throw new ConflictException('Another administrator changed this feature. Refresh and try again.');
      }
      if (previous === input.mode) throw new BadRequestException('Choose a different status.');
      const [saved] = await tx.update(platformSettings).set({ value: input.mode, updatedAt: new Date() })
        .where(eq(platformSettings.key, key)).returning();
      await this.audit.log(actor, 'launch_feature.changed', 'launch_feature', feature, {
        previous, mode: input.mode, reasonCode: input.reasonCode, reason: reasonLabels[input.reasonCode],
      }, tx);
      return { feature, mode: input.mode, changedAt: saved.updatedAt.toISOString() };
    });
  }
}

@Injectable()
export class LaunchFeatureGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly controls: LaunchControlsService) {}
  async canActivate(context: ExecutionContext) {
    const feature = this.reflector.getAllAndOverride<LaunchFeature>(FEATURE, [context.getHandler(), context.getClass()]);
    if (feature) await this.controls.assertLive(feature);
    return true;
  }
}

@Controller()
export class LaunchControlsController {
  constructor(private readonly controls: LaunchControlsService) {}

  @Public() @Get('launch-status') @Header('Cache-Control', 'no-store')
  async publicStatus() {
    return Object.fromEntries((await this.controls.list()).map(({ feature, mode }) => [feature, mode]));
  }

  @Roles('SUPER_ADMIN') @Get('admin/launch-controls') @Header('Cache-Control', 'no-store')
  list() { return this.controls.list(); }

  @Roles('SUPER_ADMIN') @Put('admin/launch-controls/:feature')
  change(@CurrentUser() actor: AuthUser, @Param('feature') feature: string, @Body() body: unknown) {
    const input = changeSchema.safeParse(body);
    if (!features.includes(feature as LaunchFeature) || !input.success) {
      throw new BadRequestException('Select a valid feature, status and audit reason.');
    }
    return this.controls.change(actor, feature as LaunchFeature, input.data);
  }
}
