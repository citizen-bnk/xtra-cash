import {
  BadRequestException, Body, CanActivate, ConflictException, Controller, ExecutionContext,
  ForbiddenException, Get, Header, Injectable, Param, Put, ServiceUnavailableException, SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { LAUNCH_CATEGORIES, LAUNCH_FEATURES, LAUNCH_MODES, type LaunchCategory, type LaunchCategoryRecord, type LaunchFeature, type LaunchMode, type LaunchRecord } from '@xtra/shared';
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
const categoryKeyFor = (category: LaunchCategory) => 'launch.category.' + category;
const categories = Object.keys(LAUNCH_CATEGORIES) as LaunchCategory[];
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
const categoryChangeSchema = z.object({
  visible: z.boolean(),
  expectedVisible: z.boolean(),
  expectedChangedAt: z.string().datetime().nullable(),
}).strict();

function readMode(feature: LaunchFeature, value: unknown, walletTopupsConfigured = false): LaunchMode {
  if (value === undefined) return feature === 'bnplPurchases' ? 'OFF'
    : feature === 'wholesaleLending' || feature === 'investmentProducts' ? 'HIDDEN'
    : feature === 'googleSignIn' || feature === 'linkedinSignIn' || feature === 'billPayments' || feature === 'voucherHub' || feature === 'walletTransfers' || feature === 'cardServices' || feature === 'developerApi' || (feature === 'walletTopups' && !walletTopupsConfigured) ? 'OFF' : 'LIVE';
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

  async listCategories(): Promise<LaunchCategoryRecord[]> {
    const rows = await this.db.select().from(platformSettings).where(inArray(platformSettings.key, categories.map(categoryKeyFor)));
    const byKey = new Map(rows.map(row => [row.key, row]));
    return categories.map(category => {
      const row = byKey.get(categoryKeyFor(category));
      if (row && row.value !== 'VISIBLE' && row.value !== 'HIDDEN') throw new ServiceUnavailableException('Feature category availability could not be verified.');
      return { category, visible: row?.value !== 'HIDDEN', changedAt: row?.updatedAt.toISOString() ?? null };
    });
  }

  async changeCategory(actor: AuthUser, category: LaunchCategory, input: z.infer<typeof categoryChangeSchema>): Promise<LaunchCategoryRecord> {
    if (!actor.roles.includes('SUPER_ADMIN') || actor.supportSessionId) throw new ForbiddenException();
    const key = categoryKeyFor(category);
    return this.db.transaction(async tx => {
      const [initial] = await tx.insert(platformSettings).values({ key, value: 'VISIBLE' })
        .onConflictDoNothing({ target: platformSettings.key }).returning({ key: platformSettings.key });
      const [current] = await tx.select().from(platformSettings).where(eq(platformSettings.key, key)).for('update');
      const visible = current.value === 'VISIBLE';
      const changedAt = initial ? null : current.updatedAt.toISOString();
      if (visible !== input.expectedVisible || changedAt !== input.expectedChangedAt) throw new ConflictException('Another administrator changed this category. Refresh and try again.');
      if (visible === input.visible) throw new BadRequestException('Choose a different visibility setting.');
      const [saved] = await tx.update(platformSettings).set({ value: input.visible ? 'VISIBLE' : 'HIDDEN', updatedAt: new Date() })
        .where(eq(platformSettings.key, key)).returning();
      await this.audit.log(actor, 'launch_category.visibility_changed', 'launch_category', category, { visible, nextVisible: input.visible }, tx);
      return { category, visible: input.visible, changedAt: saved.updatedAt.toISOString() };
    });
  }

  private async categoryVisible(feature: LaunchFeature) {
    const category = LAUNCH_FEATURES[feature].category;
    const [row] = await this.db.select({ value: platformSettings.value }).from(platformSettings).where(eq(platformSettings.key, categoryKeyFor(category)));
    if (row && row.value !== 'VISIBLE' && row.value !== 'HIDDEN') throw new ServiceUnavailableException('Feature category availability could not be verified.');
    return row?.value !== 'HIDDEN';
  }

  async isLive(feature: LaunchFeature) {
    if (!await this.categoryVisible(feature)) return false;
    const [row] = await this.db.select({ value: platformSettings.value })
      .from(platformSettings).where(eq(platformSettings.key, keyFor(feature)));
    return readMode(feature, row?.value) === 'LIVE';
  }

  async assertLive(feature: LaunchFeature, actorRoles?: string[]) {
    if (actorRoles?.includes('SUPER_ADMIN')) return;
    const unavailable=(message:string):never=>{throw new ServiceUnavailableException({message,code:'FEATURE_UNAVAILABLE',recovery:{kind:'review',label:'Review available services'}});};
    if (!await this.categoryVisible(feature)) unavailable(LAUNCH_CATEGORIES[LAUNCH_FEATURES[feature].category].label + ' is not available.');
    const [row] = await this.db.select({ value: platformSettings.value })
      .from(platformSettings).where(eq(platformSettings.key, keyFor(feature)));
    const [depositSettings] = feature === 'walletTopups'
      ? await this.db.select({ value: platformSettings.value }).from(platformSettings).where(eq(platformSettings.key, WALLET_DEPOSIT_SETTINGS_KEY))
      : [undefined];
    const walletTopupsConfigured = !!(formatWalletDepositDetails(depositSettings?.value) || process.env.WALLET_DEPOSIT_BANK_DETAILS?.trim());
    const mode = readMode(feature, row?.value, walletTopupsConfigured);
    const label = LAUNCH_FEATURES[feature].label;
    if (mode === 'MAINTENANCE') unavailable(label + ' is temporarily unavailable. Try again later.');
    if (mode === 'OFF') unavailable(label + ' is coming soon.');
    if (mode === 'HIDDEN') unavailable(label + ' is not available.');
  }

  async change(actor: AuthUser, feature: LaunchFeature, input: z.infer<typeof changeSchema>): Promise<LaunchRecord> {
    if (!actor.roles.includes('SUPER_ADMIN') || actor.supportSessionId) throw new ForbiddenException();
    const key = keyFor(feature);
    if (input.mode === 'LIVE' && feature === 'googleSignIn' && !(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.AUTH_WEB_ORIGIN)) {
      throw new BadRequestException('Configure the Google client ID, secret and secure sign-in origin before enabling Google sign-in.');
    }
    if (input.mode === 'LIVE' && feature === 'linkedinSignIn' && !(process.env.LINKEDIN_CLIENT_ID && process.env.LINKEDIN_CLIENT_SECRET && process.env.AUTH_WEB_ORIGIN)) {
      throw new BadRequestException('Configure the LinkedIn client ID, secret and secure sign-in origin before enabling LinkedIn sign-in.');
    }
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
    const actor = context.switchToHttp().getRequest<{ user?: AuthUser }>().user;
    if (feature) await this.controls.assertLive(feature, actor?.roles);
    return true;
  }
}

@Controller()
export class LaunchControlsController {
  constructor(private readonly controls: LaunchControlsService) {}

  @Public() @Get('launch-status') @Header('Cache-Control', 'no-store')
  async publicStatus() {
    const [features, categories] = await Promise.all([this.controls.list(), this.controls.listCategories()]);
    const visibility = new Map(categories.map(row => [row.category, row.visible]));
    return Object.fromEntries(features.map(({ feature, mode }) => [feature, visibility.get(LAUNCH_FEATURES[feature].category) === false ? 'HIDDEN' : mode]));
  }

  @Roles('SUPER_ADMIN') @Get('admin/launch-controls') @Header('Cache-Control', 'no-store')
  list() { return this.controls.list(); }

  @Roles('SUPER_ADMIN') @Get('admin/launch-control-categories') @Header('Cache-Control', 'no-store')
  listCategories() { return this.controls.listCategories(); }

  @Roles('SUPER_ADMIN') @Put('admin/launch-controls/:feature')
  change(@CurrentUser() actor: AuthUser, @Param('feature') feature: string, @Body() body: unknown) {
    const input = changeSchema.safeParse(body);
    if (!features.includes(feature as LaunchFeature) || !input.success) {
      throw new BadRequestException('Select a valid feature, status and audit reason.');
    }
    return this.controls.change(actor, feature as LaunchFeature, input.data);
  }

  @Roles('SUPER_ADMIN') @Put('admin/launch-control-categories/:category')
  changeCategory(@CurrentUser() actor: AuthUser, @Param('category') category: string, @Body() body: unknown) {
    const input = categoryChangeSchema.safeParse(body);
    if (!categories.includes(category as LaunchCategory) || !input.success) throw new BadRequestException('Choose a valid category visibility.');
    return this.controls.changeCategory(actor, category as LaunchCategory, input.data);
  }
}
