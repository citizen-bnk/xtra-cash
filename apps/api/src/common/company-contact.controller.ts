import { Body, Controller, Get, Post, ServiceUnavailableException } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { CurrentUser, type AuthUser } from './auth';
import { AuditService } from './audit.service';
import { companyAddress, companyDepartmentFor, companySender, visibleCompanyDepartments } from './company-email-directory';

const contactInput = z.object({
  department: z.string().min(1).max(40),
  subject: z.string().trim().min(3).max(140),
  message: z.string().trim().min(10).max(4000),
  requestId: z.string().uuid(),
}).strict();

const html = (value: string) => value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!);

@Controller('contact')
export class CompanyContactController {
  constructor(private readonly audit: AuditService) {}

  @Get('departments')
  departments(@CurrentUser() actor: AuthUser) {
    return { items: visibleCompanyDepartments(actor.roles) };
  }

  @Post('message')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async send(@CurrentUser() actor: AuthUser, @Body() raw: unknown) {
    const input = contactInput.parse(raw);
    const department = companyDepartmentFor(input.department, actor.roles);
    if (!department) return { accepted: false, message: 'That team is not available to this account. Choose another team.' };
    if (!actor.email) return { accepted: false, message: 'Add and verify an email address in your profile before contacting a XTRA-CASH team.' };
    if (!process.env.RESEND_API_KEY || !process.env.NOTIFICATION_FROM_EMAIL) {
      throw new ServiceUnavailableException('Email delivery is not configured. Your message was not sent.');
    }

    const reference = `XC-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${input.requestId.slice(0, 8).toUpperCase()}`;
    const text = [
      `XTRA-CASH ${department.label} message`,
      `Reference: ${reference}`,
      `From account: ${actor.email}`,
      `Subject: ${input.subject}`,
      '',
      input.message,
      '',
      'For your security, do not send passwords, PINs, one-time codes or full card security details.',
    ].join('\n');
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        'content-type': 'application/json',
        'Idempotency-Key': `company-contact/${actor.id}/${input.requestId}`,
      },
      body: JSON.stringify({
        from: companySender(department.key),
        to: [department.email],
        reply_to: actor.email,
        subject: `[${department.label}] ${input.subject}`,
        text,
        html: `<div style="font-family:Arial,sans-serif;color:#241039;max-width:640px;margin:auto"><div style="background:#5b087e;color:#fff;padding:20px 24px;border-radius:14px 14px 0 0;font-weight:700">XTRA-CASH · ${html(department.label)}</div><div style="padding:24px;border:1px solid #eadcf2;border-radius:0 0 14px 14px"><p><b>Reference</b> ${html(reference)}</p><p><b>From account</b> ${html(actor.email)}</p><p><b>Subject</b> ${html(input.subject)}</p><div style="white-space:pre-wrap;line-height:1.6">${html(input.message)}</div><p style="font-size:12px;color:#665b70">Do not reply asking for passwords, PINs or one-time codes.</p></div></div>`,
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) throw new ServiceUnavailableException('We could not send your message. It has not been marked as sent; please try again later.');

    await this.audit.log(actor, 'company_contact.email_sent', 'company_department', department.key, { reference });

    // A receipt is helpful, but a failed acknowledgement must not turn a delivered message into a retry.
    try {
      await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          'content-type': 'application/json',
          'Idempotency-Key': `company-contact-ack/${actor.id}/${input.requestId}`,
        },
        body: JSON.stringify({
          from: companySender(department.key),
          to: [actor.email],
          reply_to: companyAddress(department.key),
          subject: `XTRA-CASH received your message · ${reference}`,
          text: `Your message to ${department.label} has been received. Reference: ${reference}. Reply to this email to continue the conversation. Do not include passwords, PINs or one-time codes.`,
          html: `<div style="font-family:Arial,sans-serif;color:#241039;max-width:560px;margin:auto"><div style="background:#5b087e;color:#fff;padding:20px 24px;border-radius:14px 14px 0 0;font-weight:700">XTRA-CASH</div><div style="padding:24px;border:1px solid #eadcf2;border-radius:0 0 14px 14px"><h2>Message received</h2><p>Your message to ${html(department.label)} has been received.</p><p><b>Reference:</b> ${html(reference)}</p><p>Reply to this email to continue the conversation. Never email passwords, PINs or one-time codes.</p></div></div>`,
        }),
        redirect: 'error',
        signal: AbortSignal.timeout(8_000),
      });
    } catch { /* Acknowledgement failure does not change the accepted message state. */ }

    return { accepted: true, reference, department: department.label };
  }
}

