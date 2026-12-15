import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from '../common/db.module';
import { saProvinces } from './sa-provinces';

export const DEFAULT_LOAN_POLICY = { commitmentBps: 300, minimumBps: 50, stepBps: 100, bufferBps: 100 };
export type LoanPolicy = typeof DEFAULT_LOAN_POLICY;

type Point = readonly number[];
function inRing(point: Point, ring: readonly Point[]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a[1] > point[1]) !== (b[1] > point[1]) && point[0] < (b[0] - a[0]) * (point[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}
export function provinceAt(latitude: number, longitude: number): string | null {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude)>90 || Math.abs(longitude)>180) return null;
  const point = [longitude, latitude];
  for (const feature of saProvinces.features) {
    const g = feature.geometry;
    const polygons = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
    for (const polygon of polygons) {
      if (inRing(point, polygon[0]) && !polygon.slice(1).some(ring => inRing(point, ring))) return feature.properties.PROVINCE;
    }
  }
  return null;
}

@Injectable()
export class LoanPolicyService {
  constructor(@Inject(PG_POOL) private pool: Pool) {}
  async get(): Promise<LoanPolicy> {
    const r = await this.pool.query("SELECT value FROM platform_settings WHERE key='loan.policy'");
    return { ...DEFAULT_LOAN_POLICY, ...(r.rows[0]?.value ?? {}) };
  }
  async update(policy: LoanPolicy) {
    for (const [key, max] of Object.entries({ commitmentBps: 10000, minimumBps: 250, stepBps: 250, bufferBps: 1000 })) {
      const value = policy[key as keyof LoanPolicy];
      if (!Number.isInteger(value) || value < 0 || value > max || ((key === 'stepBps' || key === 'commitmentBps') && value === 0))
        throw new BadRequestException('Enter valid percentages for the loan settings.');
    }
    await this.pool.query("INSERT INTO platform_settings(key,value) VALUES('loan.policy',$1::jsonb) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=now()", [JSON.stringify(policy)]);
    await this.pool.query('UPDATE lender_fee_commitments SET commitment_rate_bps=$1 WHERE paid_at IS NULL', [policy.commitmentBps]);
    return policy;
  }
  async limits(userId: string, latitude?: number, longitude?: number) {
    const policy = await this.get();
    let province = latitude !== undefined && longitude !== undefined ? provinceAt(latitude, longitude) : null;
    if (!province) {
      const profile = await this.pool.query('SELECT province FROM kyc_profiles WHERE user_id=$1', [userId]);
      province = profile.rows[0]?.province ?? null;
    }
    if (!province) return { province: null, availableCents: 0, minCents: 0, maxCents: 0, stepCents: 0, policy };
    const result = await this.pool.query(
      "SELECT COALESCE(SUM(capacity),0)::text AS total FROM (" +
      "SELECT l.id, LEAST(l.available_cents, GREATEST(0,c.personal_limit-c.personal_committed), MAX(o.max_amount_per_user_cents)) AS capacity " +
      "FROM lender_orgs l JOIN lender_capacity c ON c.lender_id=l.id JOIN loan_offers o ON o.lender_id=l.id " +
      "WHERE l.accreditation_status='ACCREDITED' AND o.active AND o.product_type='PERSONAL' " +
      "AND (cardinality(o.provinces)=0 OR $1=ANY(o.provinces)) GROUP BY l.id,l.available_cents,c.personal_limit,c.personal_committed" +
      ") q WHERE capacity>0", [province]);
    const availableCents = Math.max(0, Number(result.rows[0].total));
    const minCents = availableCents ? Math.min(availableCents, Math.max(100, Math.ceil(availableCents * policy.minimumBps / 10000 / 100) * 100)) : 0;
    const maxCents = Math.floor(availableCents * (10000 + policy.bufferBps) / 10000 / 100) * 100;
    const stepCents = Math.max(100, Math.round(availableCents * policy.stepBps / 10000 / 100) * 100);
    return { province, availableCents, minCents, maxCents, stepCents, policy };
  }
}
