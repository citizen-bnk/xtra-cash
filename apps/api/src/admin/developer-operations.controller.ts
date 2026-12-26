import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, NotFoundException, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { CurrentUser, Roles, type AuthUser } from '../common/auth';
import { AuditService } from '../common/audit.service';
import { RequiresLiveFeature } from '../common/launch-controls';
import { InjectDb } from '../common/db.module';
import type { Db } from '../db/client';
import { parse } from '../payday/payday.dto';

const createInput = z.object({ email: z.string().trim().email().max(254), organization: z.string().trim().min(2).max(180) }).strict();
const commandInput = z.discriminatedUnion('action', [
  z.object({ action: z.literal('organization'), organization: z.string().trim().min(2).max(180) }).strict(),
  z.object({ action: z.literal('suspend'), reason: z.string().trim().min(3).max(800) }).strict(),
  z.object({ action: z.literal('restore'), reason: z.string().trim().min(3).max(800) }).strict(),
  z.object({ action: z.literal('note'), reason: z.string().trim().min(3).max(1500) }).strict(),
]);

@Injectable()
export class DeveloperOperationsService {
  constructor(@InjectDb() private db: Db, private audit: AuditService) {}

  async list(q?: string, after?: string) {
    const needle = q?.trim().slice(0, 160) || '';
    const cursor = after || '';
    const result = await this.db.execute(sql`SELECT id,email,organization,status,suspended_at,notes,created_at
      FROM xtra_developer_accounts WHERE id::text>${cursor}
      AND (${needle}='' OR email ILIKE '%'||${needle}||'%' OR organization ILIKE '%'||${needle}||'%')
      ORDER BY id LIMIT 51`);
    const rows = result.rows.slice(0, 50) as any[];
    return { developers: rows.map(row => ({ id: row.id, email: row.email, organization: row.organization,
      suspended_at: row.suspended_at, has_billing: false, subscription_status: null, open_cases: 0 })),
      next: result.rows.length > 50 ? rows.at(-1)?.id ?? null : null,
      capabilities: ['developer registry', 'notes', 'suspend and restore access'] };
  }

  async create(actor: AuthUser, raw: unknown) {
    const input = parse(createInput, raw);
    const email = input.email.toLowerCase();
    const inserted = await this.db.execute(sql`INSERT INTO xtra_developer_accounts(email,organization,created_by)
      VALUES(${email},${input.organization},${actor.id}) ON CONFLICT(email) DO NOTHING RETURNING id`);
    if (!inserted.rows.length) throw new BadRequestException('A developer with this email is already registered.');
    const id = String((inserted.rows[0] as any).id);
    await this.audit.log(actor, 'developer.created', 'developer_account', id, { email, organization: input.organization });
    return { id };
  }

  async detail(id: string) {
    const result = await this.db.execute(sql`SELECT id,email,organization,status,suspended_at,notes,created_at
      FROM xtra_developer_accounts WHERE id=${id}`);
    const row = result.rows[0] as any;
    if (!row) throw new NotFoundException('Developer record not found.');
    const activity = await this.db.execute(sql`SELECT id,actor_email AS actor,action AS kind,meta AS details,created_at
      FROM audit_logs WHERE entity_type='developer_account' AND entity_id=${id} ORDER BY created_at DESC LIMIT 30`);
    return { developer: { email: row.email, organization: row.organization, suspended_at: row.suspended_at,
      has_billing: false, status: row.status, notes: row.notes, created_at: row.created_at },
      agreements: [], rates: [], revenue: [], totals: [], cases: [], keys: [], usage: [], billing: [],
      activity: activity.rows, capabilities: ['developer registry', 'notes', 'suspend and restore access'] };
  }

  async command(actor: AuthUser, id: string, raw: unknown) {
    const input = parse(commandInput, raw);
    const existing = await this.db.execute(sql`SELECT id FROM xtra_developer_accounts WHERE id=${id}`);
    if (!existing.rows.length) throw new NotFoundException('Developer record not found.');
    if (input.action === 'suspend' || input.action === 'restore') {
      if (!actor.roles.includes('SUPER_ADMIN')) throw new ForbiddenException('Only a super admin can change developer access.');
      const suspended = input.action === 'suspend';
      await this.db.execute(sql`UPDATE xtra_developer_accounts SET status=${suspended ? 'SUSPENDED' : 'ACTIVE'},
        suspended_at=${suspended ? sql`now()` : null},updated_at=now() WHERE id=${id}`);
      await this.audit.log(actor, suspended ? 'developer.suspended' : 'developer.restored', 'developer_account', id, { reason: input.reason });
    } else if (input.action === 'organization') {
      await this.db.execute(sql`UPDATE xtra_developer_accounts SET organization=${input.organization},updated_at=now() WHERE id=${id}`);
      await this.audit.log(actor, 'developer.organization_updated', 'developer_account', id, { organization: input.organization });
    } else {
      await this.db.execute(sql`UPDATE xtra_developer_accounts SET notes=${input.reason},updated_at=now() WHERE id=${id}`);
      await this.audit.log(actor, 'developer.note_updated', 'developer_account', id, { note: input.reason });
    }
    return { changed: 1 };
  }
}

@Controller('admin/developers')
@Roles('ADMIN', 'SUPER_ADMIN')
export class DeveloperOperationsController {
  constructor(private service: DeveloperOperationsService) {}
  @Get() list(@Query('q') q?: string, @Query('after') after?: string) { return this.service.list(q, after); }
  @RequiresLiveFeature('developerApi') @Post() create(@CurrentUser() actor: AuthUser, @Body() body: unknown) { return this.service.create(actor, body); }
  @Get(':id') detail(@Param('id', ParseUUIDPipe) id: string) { return this.service.detail(id); }
  @Post(':id') command(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    if (actor.supportSessionId) throw new ForbiddenException('Use your own staff session for developer operations.');
    return this.service.command(actor, id, body);
  }
}
