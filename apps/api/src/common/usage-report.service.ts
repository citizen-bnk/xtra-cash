import { ForbiddenException, Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { InjectDb } from './db.module';
import type { Db } from '../db/client';
import type { AuthUser } from './auth';
import { auditLogs, lenderOrgs } from '../db/schema';

const integer = (value: unknown) => Number(value ?? 0);

@Injectable()
export class UsageReportService {
  constructor(@InjectDb() private db: Db) {}

  async recordScreen(actor: AuthUser, area: string, screen: string) {
    if (area === 'LENDER' && !actor.roles.includes('LENDER')) throw new ForbiddenException();
    if (area === 'AFFILIATE' && !actor.roles.includes('AFFILIATE')) throw new ForbiddenException();
    if (area === 'ADMIN' && !actor.roles.includes('ADMIN')) throw new ForbiddenException();
    if (area === 'SUPER_ADMIN' && !actor.roles.includes('SUPER_ADMIN')) throw new ForbiddenException();
    await this.db.insert(auditLogs).values({
      actorId: actor.supportAdminId ?? actor.id,
      actorEmail: null,
      action: 'usage.screen_view',
      entityType: 'screen',
      entityId: screen,
      meta: { area, source: 'PWA' },
    });
    return { recorded: true };
  }

  async platform(days: number) {
    const since = new Date(Date.now() - days * 86_400_000);
    const [summary, trend, screens, actions, roles, funnel] = await Promise.all([
      this.db.execute<{ screen_views: string; api_actions: string; unique_users: string; failures: string; avg_duration_ms: string; p95_duration_ms: string }>(sql`
        SELECT count(*) FILTER (WHERE action = 'usage.screen_view')::text AS screen_views,
          count(*) FILTER (WHERE action = 'activity.request_finished')::text AS api_actions,
          count(DISTINCT actor_id)::text AS unique_users,
          count(*) FILTER (WHERE action = 'activity.request_finished' AND meta->>'outcome' = 'FAILED')::text AS failures,
          coalesce(avg((meta->>'durationMs')::numeric) FILTER (WHERE action = 'activity.request_finished' AND meta->>'durationMs' ~ '^[0-9]+$'), 0)::text AS avg_duration_ms,
          coalesce(percentile_cont(0.95) WITHIN GROUP (ORDER BY (meta->>'durationMs')::numeric) FILTER (WHERE action = 'activity.request_finished' AND meta->>'durationMs' ~ '^[0-9]+$'), 0)::text AS p95_duration_ms
        FROM audit_logs WHERE created_at >= ${since.toISOString()} AND action IN ('usage.screen_view','activity.request_finished')`),
      this.db.execute<{ date: string; views: string; active_users: string }>(sql`
        SELECT to_char(timezone('Africa/Johannesburg', created_at)::date, 'YYYY-MM-DD') AS date,
          count(*)::text AS views, count(DISTINCT actor_id)::text AS active_users
        FROM audit_logs WHERE action = 'usage.screen_view' AND created_at >= ${since.toISOString()}
        GROUP BY 1 ORDER BY 1`),
      this.db.execute<{ screen: string; views: string; users: string }>(sql`
        SELECT entity_id AS screen, count(*)::text AS views, count(DISTINCT actor_id)::text AS users
        FROM audit_logs WHERE action = 'usage.screen_view' AND created_at >= ${since.toISOString()}
        GROUP BY entity_id ORDER BY count(*) DESC LIMIT 12`),
      this.db.execute<{ operation: string; calls: string; failures: string; avg_duration_ms: string }>(sql`
        SELECT coalesce(meta->>'operation','Other') AS operation, count(*)::text AS calls,
          count(*) FILTER (WHERE meta->>'outcome' = 'FAILED')::text AS failures,
          coalesce(avg((meta->>'durationMs')::numeric) FILTER (WHERE meta->>'durationMs' ~ '^[0-9]+$'),0)::text AS avg_duration_ms
        FROM audit_logs WHERE action = 'activity.request_finished' AND created_at >= ${since.toISOString()}
        GROUP BY 1 ORDER BY count(*) DESC LIMIT 12`),
      this.db.execute<{ role: string; views: string; users: string }>(sql`
        SELECT role::text AS role, count(*)::text AS views, count(DISTINCT a.actor_id)::text AS users
        FROM audit_logs a JOIN users u ON u.id = a.actor_id CROSS JOIN LATERAL unnest(u.roles) AS role
        WHERE a.action = 'usage.screen_view' AND a.created_at >= ${since.toISOString()}
        GROUP BY role ORDER BY count(*) DESC`),
      this.db.execute<{ status: string; applications: string }>(sql`
        SELECT status::text AS status, count(*)::text AS applications
        FROM personal_loan_applications WHERE created_at >= ${since.toISOString()}
        GROUP BY status ORDER BY count(*) DESC`),
    ]);
    const totals = summary.rows[0];
    const apiActions = integer(totals?.api_actions);
    const failures = integer(totals?.failures);
    return {
      days,
      generatedAt: new Date().toISOString(),
      summary: {
        screenViews: integer(totals?.screen_views), apiActions, uniqueUsers: integer(totals?.unique_users),
        failedActions: failures, failureRate: apiActions ? failures / apiActions : 0,
        averageResponseMs: Math.round(integer(totals?.avg_duration_ms)), p95ResponseMs: Math.round(integer(totals?.p95_duration_ms)),
      },
      daily: trend.rows.map(row => ({ date: row.date, views: integer(row.views), activeUsers: integer(row.active_users) })),
      screens: screens.rows.map(row => ({ screen: row.screen, views: integer(row.views), users: integer(row.users) })),
      actions: actions.rows.map(row => ({ operation: row.operation, calls: integer(row.calls), failures: integer(row.failures), averageResponseMs: Math.round(integer(row.avg_duration_ms)) })),
      roles: roles.rows.map(row => ({ role: row.role, views: integer(row.views), users: integer(row.users) })),
      applicationsByCurrentStatus: funnel.rows.map(row => ({ status: row.status, applications: integer(row.applications) })),
      scope: 'Platform-wide authenticated activity. Screen names are aggregated; URLs, message contents, documents and financial identifiers are not collected here.',
    };
  }

  async lender(days: number, actorId: string) {
    const since = new Date(Date.now() - days * 86_400_000);
    const org = await this.db.query.lenderOrgs.findFirst({ where: eq(lenderOrgs.ownerUserId, actorId), columns: { id: true } });
    if (!org) return { days, generatedAt: new Date().toISOString(), summary: { screenViews: 0, actions: 0, failedActions: 0, failureRate: 0 }, daily: [], screens: [], applicationsByCurrentStatus: [], loansByStatus: [], scope: 'Lender workspace activity is available after the lender profile is created.' };
    const [summary, daily, screens, applications, loans] = await Promise.all([
      this.db.execute<{ views: string; actions: string; failures: string }>(sql`
        SELECT count(*) FILTER (WHERE action = 'usage.screen_view')::text AS views,
          count(*) FILTER (WHERE action = 'activity.request_finished')::text AS actions,
          count(*) FILTER (WHERE action = 'activity.request_finished' AND meta->>'outcome' = 'FAILED')::text AS failures
        FROM audit_logs WHERE actor_id = ${actorId} AND created_at >= ${since.toISOString()} AND action IN ('usage.screen_view','activity.request_finished')`),
      this.db.execute<{ date: string; views: string }>(sql`
        SELECT to_char(timezone('Africa/Johannesburg', created_at)::date, 'YYYY-MM-DD') AS date, count(*)::text AS views
        FROM audit_logs WHERE actor_id = ${actorId} AND action = 'usage.screen_view' AND created_at >= ${since.toISOString()}
        GROUP BY 1 ORDER BY 1`),
      this.db.execute<{ screen: string; views: string }>(sql`
        SELECT entity_id AS screen, count(*)::text AS views FROM audit_logs
        WHERE actor_id = ${actorId} AND action = 'usage.screen_view' AND created_at >= ${since.toISOString()}
        GROUP BY entity_id ORDER BY count(*) DESC LIMIT 8`),
      this.db.execute<{ status: string; count: string }>(sql`
        SELECT status::text AS status, count(*)::text AS count FROM personal_loan_applications
        WHERE lender_id = ${org.id} AND created_at >= ${since.toISOString()} GROUP BY status ORDER BY count(*) DESC`),
      this.db.execute<{ status: string; count: string }>(sql`
        SELECT status::text AS status, count(*)::text AS count FROM loans WHERE lender_id = ${org.id} GROUP BY status`),
    ]);
    const totals = summary.rows[0];
    const actionsCount = integer(totals?.actions), failedCount = integer(totals?.failures);
    return {
      days,
      generatedAt: new Date().toISOString(),
      summary: { screenViews: integer(totals?.views), actions: actionsCount, failedActions: failedCount, failureRate: actionsCount ? failedCount / actionsCount : 0 },
      daily: daily.rows.map(row => ({ date: row.date, views: integer(row.views) })),
      screens: screens.rows.map(row => ({ screen: row.screen, views: integer(row.views) })),
      applicationsByCurrentStatus: applications.rows.map(row => ({ status: row.status, count: integer(row.count) })),
      loansByStatus: loans.rows.map(row => ({ status: row.status, count: integer(row.count) })),
      scope: 'Only your lender account activity and applications assigned to your lender are included.',
    };
  }
}

