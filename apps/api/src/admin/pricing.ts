import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Header, Injectable, Post } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { CurrentUser, Roles, type AuthUser } from '../common/auth';
import { AuditService } from '../common/audit.service';
import { InjectDb } from '../common/db.module';
import type { Db } from '../db/client';
import { platformSettings } from '../db/schema';

const key = 'billing.price_catalogue';
const changeInput = z.object({
  code: z.string().regex(/^[A-Z][A-Z0-9_]{2,39}$/),
  label: z.string().trim().min(2).max(100),
  amountCents: z.number().int().min(0).max(100_000_000),
  interval: z.enum(['MONTHLY', 'ONE_OFF']),
  dueDays: z.number().int().min(0).max(120),
  graceDays: z.number().int().min(0).max(120),
  status: z.enum(['DRAFT', 'ACTIVE', 'RETIRED']),
  reason: z.string().trim().min(3).max(300),
  previousVersion: z.number().int().min(0),
}).strict();

type Price = Omit<z.infer<typeof changeInput>, 'previousVersion'> & {
  version: number;
  effectiveAt: string | null;
};

function currentPrices(history: Price[]) {
  const current = new Map<string, Price>();
  for (const price of history) current.set(price.code, price);
  return [...current.values()];
}

@Injectable()
export class PricingService {
  constructor(@InjectDb() private db: Db, private audit: AuditService) {}

  async catalogue() {
    const [row] = await this.db.select().from(platformSettings).where(eq(platformSettings.key, key));
    const history = (row?.value as Price[] | undefined) ?? [];
    return { currency: 'ZAR', prices: currentPrices(history), history: [...history].reverse() };
  }

  async change(actor: AuthUser, input: z.infer<typeof changeInput>) {
    if (actor.supportSessionId) throw new ForbiddenException('Use your own staff account to change billing prices.');
    return this.db.transaction(async tx => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${key},0))`);
      const [row] = await tx.select().from(platformSettings).where(eq(platformSettings.key, key));
      const history = (row?.value as Price[] | undefined) ?? [];
      const previous = currentPrices(history).find(price => price.code === input.code);
      if ((previous?.version ?? 0) !== input.previousVersion) {
        throw new ConflictException('This price changed. Reload the pricing table before saving.');
      }
      const { previousVersion, ...details } = input;
      const next: Price = { ...details, version: previousVersion + 1, effectiveAt: new Date().toISOString() };
      const value = [...history, next];
      await tx.insert(platformSettings).values({ key, value })
        .onConflictDoUpdate({ target: platformSettings.key, set: { value, updatedAt: new Date() } });
      await this.audit.log(actor, 'billing.price_version_created', 'billing_price', next.code, {
        version: next.version, previousVersion, status: next.status, reason: next.reason,
      }, tx);
      return next;
    });
  }
}

@Controller('admin/billing/pricing')
@Roles('ADMIN', 'SUPER_ADMIN')
export class PricingController {
  constructor(private pricing: PricingService) {}

  @Get() @Header('Cache-Control', 'private, no-store')
  catalogue() { return this.pricing.catalogue(); }

  @Post()
  change(@CurrentUser() actor: AuthUser, @Body() body: unknown) {
    const parsed = changeInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Enter a valid price, billing terms and reason.');
    return this.pricing.change(actor, parsed.data);
  }
}
