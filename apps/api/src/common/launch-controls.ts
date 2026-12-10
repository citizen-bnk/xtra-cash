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

const FEATURE = Symbol('launch-feature');
export const RequiresLiveFeature = (feature: LaunchFeature) => SetMetadata(FEATURE, feature);
const features = Object.keys(LAUNCH_FEATURES) as LaunchFeature[];
const keyFor = (feature: LaunchFeature) => 'launch.' + feature;
const modeSchema = z.enum(LAUNCH_MODES);
const changeSchema = z.object({
  mode: modeSchema,
  expectedMode: modeSchema,
  expectedChangedAt: z.string().datetime().nullable(),
  reason: z.string().trim().min(5).max(300),
}).strict();

function readMode(feature: LaunchFeature, value: unknown): LaunchMode {
  if (value === undefined) return feature === 'bnplPurchases' ? 'OFF'
    : feature === 'wholesaleLending' || feature === 'investmentProducts' ? 'HIDDEN'
    : feature === 'billPayments' || feature === 'voucherHub' ? 'OFF' : 'LIVE';
  const stored = modeSchema.safeParse(value);
  if (!stored.success) throw new ServiceUnavailableException('Feature availability could not be verified.');
  return stored.data;
}

@Injectable()
export class LaunchControlsService {
  constructor(@InjectDb() private readonly db: Db, private readonly audit: AuditService) {}

  async list(): Promise<LaunchRecord[]> {
    const rows = await this.db.select().from(platformSettings).where(inArray(platformSettings.key, features.map(keyFor)));
    const byKey = new Map(rows.map(row => [row.key, row]));
    return features.map(feature => {
      const row = byKey.get(keyFor(feature));
      return { feature, mode: readMode(feature, row?.value), changedAt: row?.updatedAt.toISOString() ?? null };
    });
  }

  async assertLive(feature: LaunchFeature) {
    const [row] = await this.db.select({ value: platformSettings.value })
      .from(platformSettings).where(eq(platformSettings.key, keyFor(feature)));
    const mode = readMode(feature, row?.value);
    const label = LAUNCH_FEATURES[feature].label;
    if (mode === 'MAINTENANCE') throw new ServiceUnavailableException(label + ' is temporarily unavailable. Try again later.');
    if (mode === 'OFF') throw new ServiceUnavailableException(label + ' is coming soon.');
    if (mode === 'HIDDEN') throw new ServiceUnavailableException(label + ' is not available.');
  }

  async change(actor: AuthUser, feature: LaunchFeature, input: z.infer<typeof changeSchema>): Promise<LaunchRecord> {
    if (!actor.roles.includes('SUPER_ADMIN') || actor.supportSessionId) throw new ForbiddenException();
    const key = keyFor(feature);
    return this.db.transaction(async tx => {
      const [initial] = await tx.insert(platformSettings).values({ key, value: readMode(feature, undefined) })
        .onConflictDoNothing({ target: platformSettings.key }).returning({ key: platformSettings.key });
      const [current] = await tx.select().from(platformSettings).where(eq(platformSettings.key, key)).for('update');
      const previous = readMode(feature, current.value);
      const changedAt = initial ? null : current.updatedAt.toISOString();
      if (previous !== input.expectedMode || changedAt !== input.expectedChangedAt) {
        throw new ConflictException('Another administrator changed this feature. Refresh and try again.');
      }
      if (previous === input.mode) throw new BadRequestException('Choose a different status.');
      const [saved] = await tx.update(platformSettings).set({ value: input.mode, updatedAt: new Date() })
        .where(eq(platformSettings.key, key)).returning();
      await this.audit.log(actor, 'launch_feature.changed', 'launch_feature', feature, {
        previous, mode: input.mode, reason: input.reason,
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
      throw new BadRequestException('Select a valid feature and status and enter a reason of 5–300 characters.');
    }
    return this.controls.change(actor, feature as LaunchFeature, input.data);
  }
}
