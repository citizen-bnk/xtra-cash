import { BadRequestException, ConflictException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { Inject } from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from '../common/db.module';
import { AuditService } from '../common/audit.service';
import type { AuthUser } from '../common/auth';
import { encryptIdentity } from '../auth/identity-crypto';
import { companyAddress, companySender } from '../common/company-email-directory';

type SearchResult = { title: string; url: string; description: string; contactEmail: string | null; contactPhone: string | null };
const nameKey = (value: string) => value.trim().replace(/\s+/g, ' ').toLowerCase();
const htmlEscape = (value: string) => value.replace(/[&<>"']/g, character => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]!));
const safeWebsite = (value: string) => {
  try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password ? url.toString() : null; }
  catch { return null; }
};

@Injectable()
export class BillerIntakeService {
  constructor(@Inject(PG_POOL) private pool: Pool, private audit: AuditService) {}

  async search(rawName: string): Promise<{ results: SearchResult[]; status: 'COMPLETE' | 'UNAVAILABLE' }> {
    const name = rawName.trim().replace(/\s+/g, ' ');
    if (name.length < 3 || name.length > 100) throw new BadRequestException('Enter the biller name.');
    const key = process.env.BRAVE_SEARCH_API_KEY?.trim();
    if (!key) return { results: [], status: 'UNAVAILABLE' };
    try {
      const url = new URL('https://api.search.brave.com/res/v1/web/search');
      url.searchParams.set('q', `${name} South Africa official website contact bill payments`);
      url.searchParams.set('country', 'ZA');
      url.searchParams.set('count', '6');
      const response = await fetch(url, { headers: { 'X-Subscription-Token': key, Accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
      if (!response.ok) return { results: [], status: 'UNAVAILABLE' };
      const data = await response.json() as { web?: { results?: Array<{ title?: string; url?: string; description?: string }> } };
      const results = (data.web?.results ?? []).map(row => {
        const description = String(row.description ?? '').replace(/<[^>]*>/g, '').slice(0, 300);
        return {
          title: String(row.title ?? '').replace(/<[^>]*>/g, '').slice(0, 160),
          url: safeWebsite(String(row.url ?? '')),
          description,
          contactEmail: description.match(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i)?.[0] ?? null,
          contactPhone: description.match(/(?:\+27|0)[1-9][\d\s()-]{7,15}\d/)?.[0]?.trim() ?? null,
        };
      }).filter((row): row is SearchResult => !!row.url).slice(0, 5);
      return { results, status: 'COMPLETE' };
    } catch { return { results: [], status: 'UNAVAILABLE' }; }
  }

  async request(user: AuthUser, input: { name: string; accountReference: string; estimatedAmountCents?: number; selectedWebsite?: string }) {
    const name = String(input.name ?? '').trim().replace(/\s+/g, ' ');
    if (name.length < 3 || name.length > 100) throw new BadRequestException('Enter the biller name.');
    const reference = String(input.accountReference ?? '').trim().replace(/\s+/g, '');
    if (!/^[A-Za-z0-9\-/]{4,80}$/.test(reference)) throw new BadRequestException('Enter the bill reference shown on your invoice.');
    if (input.estimatedAmountCents !== undefined && (!Number.isSafeInteger(input.estimatedAmountCents) || input.estimatedAmountCents < 100)) throw new BadRequestException('Enter a valid estimated bill amount.');
    const search = await this.search(name);
    const selected = input.selectedWebsite ? safeWebsite(input.selectedWebsite) : null;
    if (input.selectedWebsite && !selected) throw new BadRequestException('Choose a secure website from the search results.');
    if (selected && search.status === 'COMPLETE' && !search.results.some(row => row.url === selected)) throw new BadRequestException('Choose a website from these search results.');
    // A failed second search must not block the request or turn an unverified URL into an official website.
    const website = selected && search.status === 'COMPLETE' ? selected : null;
    const lead = await this.pool.query<{ id: string; name: string; website: string | null; search_results: SearchResult[]; search_status: string; outreach_due_at: Date }>(`
      INSERT INTO utility_biller_leads(name,name_key,website,search_results,search_status)
      VALUES($1,$2,$3,$4::jsonb,$5)
      ON CONFLICT(name_key) DO UPDATE SET search_results=EXCLUDED.search_results,search_status=EXCLUDED.search_status,
        website=COALESCE(utility_biller_leads.website,EXCLUDED.website),updated_at=now()
      RETURNING id,name,website,search_results,search_status,outreach_due_at`,
      [name,nameKey(name),website,JSON.stringify(search.results),search.status]);
    const mask = `${reference.slice(0, 2)}••••${reference.slice(-3)}`;
    let request;
    try {
      request = await this.pool.query(`INSERT INTO utility_biller_requests(user_id,lead_id,account_reference_encrypted,account_reference_masked,estimated_amount_cents)
        VALUES($1,$2,$3,$4,$5) RETURNING id,status,account_reference_masked,estimated_amount_cents,created_at`,
      [user.id,lead.rows[0].id,encryptIdentity(reference),mask,input.estimatedAmountCents ?? null]);
    } catch (error) { if ((error as { code?: string }).code === '23505') throw new ConflictException('You have already submitted this biller and reference. Track it below.'); throw error; }
    await this.audit.log(user,'utility_biller.requested','utility_biller_request',request.rows[0].id,{leadId:lead.rows[0].id,accountMasked:mask});
    return { ...request.rows[0], biller: lead.rows[0].name, website: lead.rows[0].website,
      searchResults: lead.rows[0].search_results, searchStatus: lead.rows[0].search_status,
      outreachDueAt: lead.rows[0].outreach_due_at, paymentAvailable: false };
  }

  customerRequests(userId: string) {
    return this.pool.query(`SELECT r.id,r.status,r.account_reference_masked,r.estimated_amount_cents,r.created_at,
      l.name AS biller,l.website,l.search_results,l.search_status,l.status AS lead_status,l.outreach_due_at,l.intro_sent_at
      FROM utility_biller_requests r JOIN utility_biller_leads l ON l.id=r.lead_id
      WHERE r.user_id=$1 ORDER BY r.created_at DESC`, [userId]).then(result => result.rows);
  }

  leads() {
    return this.pool.query(`SELECT l.*,count(r.id)::int AS request_count FROM utility_biller_leads l
      LEFT JOIN utility_biller_requests r ON r.lead_id=l.id GROUP BY l.id ORDER BY l.outreach_due_at ASC`).then(result => result.rows);
  }

  async updateLead(actor: AuthUser, id: string, input: { website?: string; contactEmail?: string; status?: string }) {
    const website = input.website?.trim() ? safeWebsite(input.website.trim()) : null;
    if (input.website?.trim() && !website) throw new BadRequestException('Enter a secure HTTPS website.');
    const current = await this.pool.query<{ website: string | null; contact_email: string | null }>('SELECT website,contact_email FROM utility_biller_leads WHERE id=$1',[id]);
    if (!current.rows[0]) throw new NotFoundException('Biller lead not found.');
    const email = input.contactEmail === undefined ? current.rows[0].contact_email : input.contactEmail.trim().toLowerCase() || null;
    const effectiveWebsite = website ?? current.rows[0].website;
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BadRequestException('Enter a valid business email.');
    if (email && (!effectiveWebsite || new URL(effectiveWebsite).hostname.replace(/^www\./, '') !== email.split('@')[1]))
      throw new BadRequestException('The contact email must use the verified biller website domain.');
    const status = input.status ?? 'RESEARCHING';
    if (!['NEW','RESEARCHING','CONTACTED','ONBOARDING','CONNECTED','CLOSED'].includes(status)) throw new BadRequestException('Choose a valid lead status.');
    const result = await this.pool.query(`UPDATE utility_biller_leads SET website=COALESCE($2,website),contact_email=$3,status=$4,updated_at=now()
      WHERE id=$1 RETURNING *`,[id,website,email,status]);
    if (!result.rows[0]) throw new NotFoundException('Biller lead not found.');
    await this.audit.log(actor,'utility_biller.lead_updated','utility_biller_lead',id,{website:website ?? undefined,contactEmail:email,status});
    return result.rows[0];
  }

  async sendIntroduction(actor: AuthUser, id: string) {
    const result = await this.pool.query(`SELECT id,name,website,contact_email,intro_sent_at FROM utility_biller_leads WHERE id=$1`,[id]);
    const lead = result.rows[0];
    if (!lead) throw new NotFoundException('Biller lead not found.');
    if (lead.intro_sent_at) throw new ConflictException('An introduction was already sent.');
    if (!lead.website || !lead.contact_email || new URL(lead.website).hostname.replace(/^www\./, '') !== lead.contact_email.split('@')[1])
      throw new BadRequestException('Verify the biller website and matching contact email first.');
    if (!process.env.RESEND_API_KEY || !process.env.NOTIFICATION_FROM_EMAIL) throw new ServiceUnavailableException('Partner email delivery is not configured.');
    const text = `Hello ${lead.name} team,\n\nXTRA-CASH customers have asked to pay your bills through our platform. We would like to discuss a secure integration for reference validation, bill lookup, payment confirmation and reconciliation. No customer information is shared in this enquiry.\n\nCould you direct us to the appropriate partnerships or integrations contact?\n\nKind regards,\nXTRA-CASH Partnerships\nhttps://xtra-cash.com`;
    const html = `<div style="font-family:Arial,sans-serif;color:#241438;line-height:1.55"><h2 style="color:#5C2394">XTRA<span style="color:#FB9320">-</span>CASH</h2><p>Hello ${htmlEscape(lead.name)} team,</p><p>XTRA-CASH customers have asked to pay your bills through our platform. We would like to discuss a secure integration for reference validation, bill lookup, payment confirmation and reconciliation. No customer information is shared in this enquiry.</p><p>Could you direct us to your partnerships or integrations contact?</p><p>Kind regards,</p><p style="border-top:2px solid #5C2394;padding-top:10px"><strong>XTRA-CASH Partnerships</strong><br><a href="https://xtra-cash.com" style="color:#5C2394">xtra-cash.com</a></p></div>`;
    const response = await fetch('https://api.resend.com/emails',{method:'POST',headers:{ authorization:`Bearer ${process.env.RESEND_API_KEY}`,'content-type':'application/json','Idempotency-Key':`biller-intro/${id}` },body:JSON.stringify({from:companySender('partners'),to:[lead.contact_email],reply_to:companyAddress('partners'),subject:`XTRA-CASH | ${lead.name} bill-payment integration enquiry`,text,html}),signal:AbortSignal.timeout(12000)});
    const delivery = await response.json().catch(() => ({})) as { id?: string };
    if (!response.ok || !delivery.id) throw new ServiceUnavailableException('The introduction was not accepted for delivery.');
    await this.pool.query(`UPDATE utility_biller_leads SET status='CONTACTED',intro_sent_at=now(),intro_message_id=$2,updated_at=now() WHERE id=$1 AND intro_sent_at IS NULL`,[id,delivery.id]);
    await this.audit.log(actor,'utility_biller.introduction_sent','utility_biller_lead',id,{recipient:lead.contact_email,messageId:delivery.id});
    return { accepted:true,recipient:lead.contact_email,messageId:delivery.id };
  }
}
