import { Body, Controller, Get, Header, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Inject } from '@nestjs/common';
import { Pool } from 'pg';
import { z } from 'zod';
import { Public } from '../common/auth';
import { PG_POOL } from '../common/db.module';
import { loadAiSdk } from '../common/esm';

const chatInput = z.object({
  messages: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().trim().min(1).max(1000) }).strict()).min(1).max(12),
}).strict();
const privateData = /(?:\b\d[ -]?){13}\b|(?:\+?27|0)(?:[\s-]?\d){9}\b|\b(?:password|one[- ]time code|otp|pin|card number|account number|id number)\s*[:=]/i;

type MetricRow = { people: number };
type Activity = { id: string; message: string; cta: 'Get Cash'; href: string };

@Controller('public/precious-affinity')
export class PublicPreciousAffinityController {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  @Public()
  @Get('activity')
  @Header('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=900')
  async activity(): Promise<{ items: Activity[] }> {
    const orgResult = await this.pool.query<{ id: string }>(
      `SELECT id FROM lender_orgs
       WHERE lower(name) LIKE '%precious affinity%'
       ORDER BY CASE WHEN lower(name) LIKE '%holdings%' THEN 0 ELSE 1 END, created_at ASC
       LIMIT 1`,
    );
    const lenderId = orgResult.rows[0]?.id;
    if (!lenderId) return { items: [] };
    const since = new Date(Date.now() - 30 * 86400000);
    const [requests, offers, funded] = await Promise.all([
      this.pool.query<MetricRow>(
        `SELECT count(DISTINCT a.user_id)::int AS people
         FROM personal_loan_applications a JOIN users u ON u.id=a.user_id
         WHERE (a.lender_id=$1 OR EXISTS (
           SELECT 1 FROM application_candidate_offers c WHERE c.application_id=a.id AND c.lender_id=$1
         )) AND a.created_at >= $2 AND a.status NOT IN ('CANCELLED','DECLINED')
         AND u.status='ACTIVE' AND coalesce(u.email,'') !~* '(demo|test|uat|sandbox)'`,
        [lenderId, since],
      ),
      this.pool.query<MetricRow>(
        `SELECT count(DISTINCT a.user_id)::int AS people
         FROM application_candidate_offers c
         JOIN personal_loan_applications a ON a.id=c.application_id
         JOIN users u ON u.id=a.user_id
         WHERE c.lender_id=$1 AND c.created_at >= $2 AND c.status IN ('SUBMITTED','SELECTED')
           AND a.status NOT IN ('CANCELLED','DECLINED') AND u.status='ACTIVE'
           AND coalesce(u.email,'') !~* '(demo|test|uat|sandbox)'`,
        [lenderId, since],
      ),
      this.pool.query<MetricRow>(
        `SELECT count(DISTINCT l.user_id)::int AS people
         FROM loans l JOIN users u ON u.id=l.user_id
         WHERE l.lender_id=$1 AND l.created_at >= $2 AND u.status='ACTIVE'
           AND coalesce(u.email,'') !~* '(demo|test|uat|sandbox)'`,
        [lenderId, since],
      ),
    ]);
    const items: Activity[] = [];
    const add = (id: string, row: MetricRow | undefined, message: string) => {
      const people = Number(row?.people ?? 0);
      // Only aggregated wording after at least five distinct active, non-demo users.
      if (people < 5) return;
      items.push({ id, message, cta: 'Get Cash', href: 'https://xtra-cash.com/register' });
    };
    add('applications', requests.rows[0], 'Several people explored credit with Precious Affinity this month.');
    add('offers', offers.rows[0], 'Several applicants received credit options this month.');
    add('funded', funded.rows[0], 'Several borrower loan accounts were opened this month.');
    return { items };
  }

  @Public()
  @Post('chat')
  @Throttle({ default: { limit: 12, ttl: 60000 } })
  async chat(@Body() body: unknown): Promise<{ message: string; actions: { label: string; href: string }[] }> {
    const parsed = chatInput.safeParse(body);
    if (!parsed.success) return { message: 'Please send a short message about Precious Affinity or XTRA-CASH services.', actions: [] };
    const latest = parsed.data.messages.at(-1)?.content ?? '';
    if (parsed.data.messages.some(m => m.role === 'user' && privateData.test(m.content))) return { message: 'For your privacy, please don’t send ID numbers, passwords, codes, card or bank details here. Sign in to XTRA-CASH for account-specific help.', actions: [{ label: 'Open XTRA-CASH', href: 'https://xtra-cash.com/login' }] };
    const actions = [
      { label: 'Get Cash', href: 'https://xtra-cash.com/register' },
      { label: 'Get Card', href: 'https://xtra-cash.com/register' },
      { label: 'Pay Bill', href: 'https://xtra-cash.com/register' },
    ];
    try {
      const { generateText, gateway } = await loadAiSdk();
      const result = await generateText({
        model: gateway(process.env.CUSTOMER_ASSISTANT_MODEL?.trim() || process.env.OFFER_ASSISTANT_MODEL?.trim() || 'inception/mercury-2.5'),
        instructions: `You are the public website assistant for Precious Affinity Holdings, an independent South African lender. The company is not owned by XTRA-CASH; XTRA-CASH provides the platform, so describe it only as the technology/platform provider or say "Powered by XTRA-CASH." Help visitors understand Precious Affinity's general credit approach and XTRA-CASH services such as account registration, personal credit applications, card requests, wallet, and bill payment. Never invent rates, fees, eligibility, approval, timelines, card availability, or existing community programmes. A Precious Affinity branded card is a concept/request and availability is subject to platform approval and issuance. Community work is an intention to explore responsible local partnerships, not a claim that projects already exist. Keep answers warm, clear, concise (under 90 words), and low-jargon. Do not request or process names, ID numbers, account data, codes, documents, payments, signatures or other private information. Do not claim access to any customer's profile or loan. For private account help, direct users to https://xtra-cash.com/login. Never perform actions or promise an outcome.`,
        messages: parsed.data.messages.map(m => ({ role: m.role, content: m.content })),
        reasoning: 'none',
        maxOutputTokens: 420,
        maxRetries: 0,
        abortSignal: AbortSignal.timeout(18000),
      });
      const message = result.text.trim().slice(0, 900);
      if (message) return { message, actions };
      console.warn('public_precious_affinity_chat_empty_model_response');
    } catch (error) {
      // A small fixed fallback keeps basic service discovery available if the AI provider is down.
      const detail = error instanceof Error ? `${error.name}: ${error.message}` : 'Unknown provider error';
      console.error('public_precious_affinity_chat_provider_error', detail.replace(/(?:Bearer\s+|(?:api[_ -]?key|token)[=: ]+)\S+/gi, '[credential redacted]').slice(0, 400));
    }
    const text = latest.toLowerCase();
    const fallback = /card/.test(text)
      ? 'Precious Affinity is exploring a branded card experience on XTRA-CASH rails. Start or sign in to your XTRA-CASH account to check what is available for you.'
      : /bill|pay/.test(text)
        ? 'You can explore bill payment after signing in or creating an XTRA-CASH account. The platform will show the payment options available to you.'
        : /loan|credit|cash|apply/.test(text)
          ? 'Precious Affinity is an independent lender. Start an application through XTRA-CASH to see the steps and any options available to you. Applying does not guarantee approval.'
          : 'I can answer general questions about Precious Affinity and XTRA-CASH services. Ask about credit applications, card requests or bill payments. For account-specific help, sign in to XTRA-CASH.';
    return { message: fallback, actions };
  }
}
