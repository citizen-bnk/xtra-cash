import { ProviderOnboardingService } from './provider-onboarding';
import { ForbiddenException } from '@nestjs/common';

describe('lender onboarding document delivery',()=>{
 const env=process.env;
 const actor={id:'admin',roles:['SUPER_ADMIN']} as never;
 const query=jest.fn(),get=jest.fn(),audit={log:jest.fn()};
 const service=new ProviderOnboardingService({query} as never,{get} as never,audit as never,{} as never,{} as never);
 const settings={contact_name:'Israel Msimango',lender_id:'lender',sender:'precious-affinity@partners.xtra-cash.com',recipient:'provider@example.com',enabled:true,copy:'office@example.com'};
 beforeEach(()=>{
  process.env={...env,PARTNER_INBOX_ENABLED:'true',PARTNER_RESEND_API_KEY:'test-only',
   PARTNER_RESEND_RECEIVING_KEY:'test-only',PARTNER_RESEND_WEBHOOK_SECRET:'test-only',PARTNER_INBOX_DOMAIN_VERIFIED:'true'};
  jest.spyOn(service,'packageEmailSettings').mockResolvedValue(settings);
  jest.spyOn(service,'agreements').mockResolvedValue([]);
  query.mockResolvedValue({rows:[]});
  get.mockResolvedValue(Buffer.from('%PDF-1.4 synthetic document'));
  jest.spyOn(global,'fetch').mockResolvedValue(Response.json({id:'test-delivery'}));
 });
 afterEach(()=>{process.env=env;jest.restoreAllMocks();jest.clearAllMocks();});
 const row={link_id:'doc',lender_id:'lender',lender_name:'Lender',provider_name:'Provider',
  status:'READY',source_kind:'ACCREDITATION',source_status:'ACCEPTED',storage_key:'private-key',original_name:'company.pdf'};
 it('sends the selected file from the lender address with a reply path and audit trail',async()=>{
  query.mockResolvedValueOnce({rows:[row]});
  const result=await service.sendDocumentPackage(actor,'case',{recipient:settings.recipient,documentIds:['doc']});
  expect(result.status).toBe('SENT');
  const payload=JSON.parse(String(jest.mocked(fetch).mock.calls[0]?.[1]?.body));
  expect(payload.from).toBe(settings.contact_name+' <'+settings.sender+'>');expect(payload.reply_to).toBe(settings.sender);
  expect(payload.text).toContain('Israel Msimango');
  expect(payload.to).toEqual([settings.recipient]);expect(payload.cc).toEqual([settings.copy]);
  expect(payload.attachments).toEqual([{filename:'company.pdf',content:Buffer.from('%PDF-1.4 synthetic document').toString('base64')}]);
  expect(audit.log).toHaveBeenCalledWith(actor,'provider.case_documents_emailed','lender_provider_case','case',expect.objectContaining({recipient:settings.recipient}));
 });
 it('rejects lender access, a different recipient, disabled inboxes and unreviewed files',async()=>{
  await expect(service.sendDocumentPackage({roles:['LENDER']} as never,'case',{recipient:settings.recipient,documentIds:['doc']})).rejects.toThrow(ForbiddenException);
  await expect(service.sendDocumentPackage(actor,'case',{recipient:'other@example.com',documentIds:['doc']})).rejects.toThrow('recorded provider');
  jest.mocked(service.packageEmailSettings).mockResolvedValueOnce({...settings,enabled:false});
  await expect(service.sendDocumentPackage(actor,'case',{recipient:settings.recipient,documentIds:['doc']})).rejects.toThrow('Enable');
  query.mockResolvedValueOnce({rows:[{...row,source_kind:'AGREEMENT',agreement_status:'SUPERSEDED'}]});
  await expect(service.sendDocumentPackage(actor,'case',{recipient:settings.recipient,documentIds:['doc']})).rejects.toThrow('source document changed');
  expect(fetch).not.toHaveBeenCalled();expect(get).not.toHaveBeenCalled();
 });
});
