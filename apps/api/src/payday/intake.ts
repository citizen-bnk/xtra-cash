import { RequiresLiveFeature } from '../common/launch-controls';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { BadRequestException, Body, Controller, Get, Header, HttpCode, Inject, Injectable, NotFoundException, Param, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Pool } from 'pg';
import { z } from 'zod';
import { PAYDAY_QUESTIONS, type PaydayAnswers, type PaydayIntake, type PaydayQuestion } from '@xtra/shared';
import { CurrentUser, Public, Roles, type AuthUser } from '../common/auth';
import { PG_POOL } from '../common/db.module';
import { parse } from './payday.dto';
import { PaydayService } from './payday.service';

const questions = Object.keys(PAYDAY_QUESTIONS) as [PaydayQuestion, ...PaydayQuestion[]];
const issueInput = z.object({
  business: z.string().trim().min(1).max(160),
  questions: z.array(z.enum(questions)).min(1).max(questions.length).refine(values => new Set(values).size === values.length),
  employerId: z.string().uuid().optional(),
}).strict();
const secret = z.string().regex(/^[\w-]{43}$/);
const openInput = z.object({ token: secret }).strict();
const answerInput = openInput.extend({
  answers: z.partialRecord(z.enum(questions), z.string().trim().min(1).max(500)),
  consent: z.literal(true),
});
const hash = (token: string) => createHash('sha256').update(token).digest('hex');
const projection = 'id,business_label,employer_id,questions,answers,created_at,expires_at,submitted_at,revoked_at';

function validateAnswer(key: PaydayQuestion, answer: string) {
  if (answer.length > PAYDAY_QUESTIONS[key].limit) return false;
  if (key === 'headcount') return /^\d+$/.test(answer) && Number(answer) >= 1 && Number(answer) <= 1000000;
  if (key === 'followUpAt') {
    const value = new Date(answer);
    return /^\d{4}-\d{2}-\d{2}$/.test(answer) && Number.isFinite(value.valueOf()) && value.toISOString().slice(0, 10) === answer;
  }
  if (key === 'registrationNumber') return answer.replace(/[^a-z0-9]/gi, '').length >= 5;
  if (key === 'contactChannel') return z.email().safeParse(answer).success || (/^\+?[0-9 ()-]+$/.test(answer) && answer.replace(/\D/g,'').length >= 7);
  return true;
}

@Injectable()
export class PaydayIntakeService {
  constructor(@Inject(PG_POOL) private readonly db: Pool, private readonly payday: PaydayService) {}

  async issue(user: AuthUser, input: z.infer<typeof issueInput>) {
    await this.payday.assertOperational(user);
    const token = randomBytes(32).toString('base64url');
    const { rows: [row] } = await this.db.query<PaydayIntake>(`INSERT INTO payday_intake_links
      (id,owner_id,employer_id,token_hash,business_label,questions,expires_at)
      SELECT $1,$2,$3,$4,$5,$6,now()+interval '7 days'
      WHERE $3::text IS NULL OR EXISTS(SELECT 1 FROM payday_employers WHERE id=$3 AND owner_id=$2)
      RETURNING ${projection}`,
    [randomUUID(),user.id,input.employerId ?? null,hash(token),input.business,JSON.stringify(input.questions)]);
    if (!row) throw new NotFoundException('Employer unavailable.');
    return { ...row, token };
  }

  async list(user: AuthUser) {
    await this.payday.assertOperational(user);
    return (await this.db.query<PaydayIntake>(`SELECT ${projection} FROM payday_intake_links i
      WHERE owner_id=$1 AND (employer_id IS NULL OR EXISTS(SELECT 1 FROM payday_employers WHERE id=i.employer_id AND owner_id=$1))
      ORDER BY created_at DESC LIMIT 50`, [user.id])).rows;
  }

  async revoke(user: AuthUser, id: string) {
    await this.payday.assertOperational(user);
    const { rows } = await this.db.query(`UPDATE payday_intake_links i SET revoked_at=now()
      WHERE id=$1 AND owner_id=$2 AND submitted_at IS NULL AND revoked_at IS NULL
      AND (employer_id IS NULL OR EXISTS(SELECT 1 FROM payday_employers WHERE id=i.employer_id AND owner_id=$2))
      RETURNING i.id`, [id,user.id]);
    if (!rows.length) throw new NotFoundException('Open link unavailable.');
    return { revoked: true };
  }

  private async lookup(token: string) {
    const { rows: [row] } = await this.db.query<Pick<PaydayIntake,'id'|'questions'|'submitted_at'>>(`
      SELECT i.id,i.questions,i.submitted_at FROM payday_intake_links i
      WHERE token_hash=$1 AND expires_at>now() AND revoked_at IS NULL
      AND (employer_id IS NULL OR EXISTS(SELECT 1 FROM payday_employers WHERE id=i.employer_id AND owner_id=i.owner_id))`, [hash(token)]);
    if (!row) throw new NotFoundException('This link is unavailable. Ask your XTRA-CASH contact for a new link.');
    return row;
  }

  async open(token: string) {
    const row = await this.lookup(token);
    return { submitted: !!row.submitted_at, questions: row.submitted_at ? [] : row.questions };
  }

  async submit(input: z.infer<typeof answerInput>) {
    const row = await this.lookup(input.token);
    if (row.submitted_at) return { submitted: true };
    const answers: PaydayAnswers = input.answers;
    const values = Object.entries(answers) as [PaydayQuestion,string][];
    if (!values.length) throw new BadRequestException('Answer at least one question to submit.');
    for (const [key, answer] of values) {
      if (!row.questions.includes(key) || !validateAnswer(key, answer)) {
        throw new BadRequestException(`Check your answer for ${PAYDAY_QUESTIONS[key].label}.`);
      }
    }
    const { rows } = await this.db.query(`UPDATE payday_intake_links i SET answers=$2,consent_version='payday-intake-v1',submitted_at=now()
      WHERE id=$1 AND revoked_at IS NULL AND expires_at>now() AND submitted_at IS NULL
      AND (employer_id IS NULL OR EXISTS(SELECT 1 FROM payday_employers WHERE id=i.employer_id AND owner_id=i.owner_id))
      RETURNING i.id`,
    [row.id,JSON.stringify(answers)]);
    if (!rows.length && !(await this.lookup(input.token)).submitted_at) throw new NotFoundException('This link is unavailable.');
    return { submitted: true };
  }
}

@Controller('payday/intake')
@Roles('SALES_REP')
export class PaydayIntakeController {
  constructor(private readonly service: PaydayIntakeService) {}
  @Get('links') @Header('Cache-Control','no-store')
  list(@CurrentUser() user: AuthUser) { return this.service.list(user); }
  @RequiresLiveFeature('payday') @Post('links') @Throttle({ default: { limit: 10, ttl: 60000 } })
  issue(@CurrentUser() user: AuthUser, @Body() body: unknown) { return this.service.issue(user,parse(issueInput,body)); }
  @Post('links/:id/revoke')
  revoke(@CurrentUser() user: AuthUser, @Param('id') id: string) { return this.service.revoke(user,parse(z.uuid(),id)); }
  @Public() @Post('open') @HttpCode(200) @Header('Cache-Control','no-store') @Throttle({ default: { limit: 30, ttl: 60000 } })
  open(@Body() body: unknown) { return this.service.open(parse(openInput,body).token); }
  @Public() @RequiresLiveFeature('payday') @Post('submit') @HttpCode(200) @Header('Cache-Control','no-store') @Throttle({ default: { limit: 12, ttl: 60000 } })
  submit(@Body() body: unknown) { return this.service.submit(parse(answerInput,body)); }
}
