import { Controller, Get } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { Public } from './common/auth';
import { InjectDb } from './common/db.module';
import { Db } from './db/client';
import { isSimulationEnabled } from './integrations/simulation';
import { isIndependentDevTarget } from './integrations/independent-dev';

@Public()
@Controller('health')
export class HealthController {
  constructor(@InjectDb() private db: Db) {}

  @Get()
  async health() {
    await this.db.execute(sql`select 1`);
    const uat = process.env.XTRA_ENVIRONMENT === 'uat' && process.env.VERCEL_PROJECT_NAME === 'xtra-cash-uat-api';
    return { status: 'ok', environment: isIndependentDevTarget() ? 'dev' : uat ? 'uat' : process.env.NODE_ENV === 'production' ? 'production' : 'development', simulatedIntegrations: isSimulationEnabled(), time: new Date().toISOString() };
  }
}

