import { Body, ConflictException, Controller, ForbiddenException, Get, Header, Injectable, NotFoundException, Param, Put } from '@nestjs/common';
import { z } from 'zod';
import { eq, sql } from 'drizzle-orm';
import { CurrentUser, Roles, type AuthUser } from '../common/auth';
import { InjectDb } from '../common/db.module';
import { AuditService } from '../common/audit.service';
import { lenderOrgs } from '../db/schema';
import { type Db, type DbOrTx } from '../db/client';
import { parse } from '../payday/payday.dto';

const products = ['PERSONAL', 'BNPL'] as const;
const productSchema = z.enum(products);
type Product = z.infer<typeof productSchema>;
const money = z.number().int().min(0).max(2147483647);
const draftSchema = z.object({
  version: z.number().int().min(0).max(2147483646),
  proposedModel: z.enum(['UNDECIDED', 'PROVIDER_LED', 'CREDIT_MALL']),
  proposedFeeBasis: z.enum(['NOT_AGREED', 'NO_UPFRONT_PROPOSED', 'FIXED_UPFRONT_PROPOSED']),
  proposedFeeCents: money.positive().nullable(),
  plannedCapacityCents: money.nullable(),
}).strict().refine(v => (v.proposedFeeBasis === 'FIXED_UPFRONT_PROPOSED') === (v.proposedFeeCents !== null), {
  message: 'Only a proposed fixed upfront fee may have a proposed amount.',
  path: ['proposedFeeCents'],
});
type Draft = z.infer<typeof draftSchema>;
type Preparation = Draft & { product: Product; status: 'PREPARATION_ONLY' };

@Injectable()
export class LenderProductPreparationService {
  constructor(@InjectDb() private readonly db: Db, private readonly audit: AuditService) {}

  private async lenderId(actor: AuthUser, conn: DbOrTx, officeId?: string) {
    if (actor.supportSessionId) throw new ForbiddenException('Support sessions cannot change product preparations.');
    if (officeId !== undefined && !actor.roles.some(r => r === 'ADMIN' || r === 'SUPER_ADMIN')) throw new ForbiddenException();
    if (officeId === undefined && !actor.roles.includes('LENDER')) throw new ForbiddenException();
    const [lender] = await conn.select({ id: lenderOrgs.id }).from(lenderOrgs)
      .where(officeId === undefined ? eq(lenderOrgs.ownerUserId, actor.id) : eq(lenderOrgs.id, officeId));
    if (!lender) throw new NotFoundException('Lender profile not found.');
    return lender.id;
  }

  private async rows(lenderId: string, conn: DbOrTx): Promise<Preparation[]> {
    const result = await conn.execute<Omit<Preparation, 'status'>>(sql`
      SELECT product, proposed_model AS "proposedModel", proposed_fee_basis AS "proposedFeeBasis",
        proposed_fee_cents AS "proposedFeeCents", planned_capacity_cents AS "plannedCapacityCents", version
      FROM lender_product_preparations WHERE lender_id = ${lenderId}
    `);
    return products.map(product => ({
      product, proposedModel: 'UNDECIDED', proposedFeeBasis: 'NOT_AGREED', proposedFeeCents: null,
      plannedCapacityCents: null, version: 0, ...result.rows.find(row => row.product === product),
      status: 'PREPARATION_ONLY',
    }));
  }

  async list(actor: AuthUser, officeId?: string) {
    return this.rows(await this.lenderId(actor, this.db, officeId), this.db);
  }

  async save(actor: AuthUser, rawProduct: string, rawDraft: unknown, officeId?: string) {
    const product = parse(productSchema, rawProduct), draft = parse(draftSchema, rawDraft);
    return this.db.transaction(async tx => {
      const lenderId = await this.lenderId(actor, tx, officeId);
      const { version, proposedModel, proposedFeeBasis, proposedFeeCents, plannedCapacityCents } = draft;
      const changed = version === 0 ? await tx.execute(sql`
        INSERT INTO lender_product_preparations (lender_id, product, proposed_model, proposed_fee_basis,
          proposed_fee_cents, planned_capacity_cents, updated_by)
        VALUES (${lenderId}, ${product}, ${proposedModel}, ${proposedFeeBasis}, ${proposedFeeCents}, ${plannedCapacityCents}, ${actor.id})
        ON CONFLICT (lender_id, product) DO NOTHING RETURNING version
      `) : await tx.execute(sql`
        UPDATE lender_product_preparations SET proposed_model = ${proposedModel}, proposed_fee_basis = ${proposedFeeBasis},
          proposed_fee_cents = ${proposedFeeCents}, planned_capacity_cents = ${plannedCapacityCents},
          version = version + 1, updated_at = now(), updated_by = ${actor.id}
        WHERE lender_id = ${lenderId} AND product = ${product} AND version = ${version} RETURNING version
      `);
      if (!changed.rows.length) throw new ConflictException('This product preparation changed. Refresh before saving.');
      await this.audit.log(actor, 'lender.product_preparation_saved', 'lender', lenderId, {
        product, proposedModel, proposedFeeBasis, proposedFeeCents, plannedCapacityCents, version: version + 1,
        status: 'PREPARATION_ONLY',
      }, tx);
      return (await this.rows(lenderId, tx)).find(row => row.product === product)!;
    });
  }
}

@Controller()
export class LenderProductPreparationController {
  constructor(private readonly preparations: LenderProductPreparationService) {}

  @Roles('LENDER') @Header('Cache-Control', 'private, no-store') @Get('lender/product-preparations')
  lenderList(@CurrentUser() actor: AuthUser) { return this.preparations.list(actor); }

  @Roles('LENDER') @Put('lender/product-preparations/:product')
  lenderSave(@CurrentUser() actor: AuthUser, @Param('product') product: string, @Body() body: unknown) {
    return this.preparations.save(actor, product, body);
  }

  @Roles('ADMIN', 'SUPER_ADMIN') @Header('Cache-Control', 'private, no-store') @Get('admin/lenders/:id/product-preparations')
  officeList(@CurrentUser() actor: AuthUser, @Param('id') id: string) { return this.preparations.list(actor, id); }

  @Roles('ADMIN', 'SUPER_ADMIN') @Put('admin/lenders/:id/product-preparations/:product')
  officeSave(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Param('product') product: string, @Body() body: unknown) {
    return this.preparations.save(actor, product, body, id);
  }
}
