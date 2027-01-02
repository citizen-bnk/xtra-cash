import { randomUUID } from 'node:crypto';
import { Body, Controller, Get, Header, HttpCode, Inject, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Pool } from 'pg';
import { z } from 'zod';
import { PG_POOL } from '../common/db.module';
import { Public, Roles } from '../common/auth';
import { parse } from './payday.dto';

const enquiry = z.object({
  businessName: z.string().trim().min(2).max(160),
  contactName: z.string().trim().min(2).max(120),
  contactEmail: z.email().max(254),
  contactPhone: z.string().trim().max(30).optional(),
  employeeRange: z.enum(['1-10','11-50','51-200','201+']).optional(),
  interest: z.enum(['PAYROLL','SALARY_ADVANCE','BOTH']),
  consent: z.literal(true),
  website: z.string().max(0).optional(),
}).strict();

@Controller('payday/enquiries')
export class PaydayPublicEnquiryController {
  constructor(@Inject(PG_POOL) private readonly db: Pool) {}

  @Public() @Post() @HttpCode(202) @Header('Cache-Control','no-store')
  @Throttle({ default: { limit: 4, ttl: 60000 } })
  async submit(@Body() body: unknown) {
    const data = parse(enquiry, body);
    await this.db.query(`INSERT INTO payday_public_enquiries
      (id,business_name,contact_name,contact_email,contact_phone,employee_range,interest,consent_version)
      VALUES ($1,$2,$3,$4,$5,$6,$7,'payday-enquiry-v1')`,
      [randomUUID(),data.businessName,data.contactName,data.contactEmail.toLowerCase(),data.contactPhone || null,data.employeeRange || null,data.interest]);
    return { received: true };
  }

  @Roles('ADMIN','SUPER_ADMIN') @Get() @Header('Cache-Control','no-store')
  async list() {
    const { rows } = await this.db.query(`SELECT id,business_name AS "businessName",contact_name AS "contactName",
      contact_email AS "contactEmail",contact_phone AS "contactPhone",employee_range AS "employeeRange",
      interest,status,created_at AS "createdAt" FROM payday_public_enquiries ORDER BY created_at DESC LIMIT 100`);
    return rows;
  }
}
