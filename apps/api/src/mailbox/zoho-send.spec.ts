import { BadRequestException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { encryptIdentity } from '../auth/identity-crypto';
import type { AuthUser } from '../common/auth';
import { UserMailbox } from './user-mailbox';
import { readZohoState, zohoAuthorize } from './zoho-oauth';

describe('outbound Zoho mail',()=>{
  const env=process.env;
  const admin={id:'admin',roles:['ADMIN']} as AuthUser;
  const draft={sender:'owner@example.com',to:'dest@example.com',subject:'Hello',body:'Message',mode:'compose'};
  const audit={log:jest.fn().mockResolvedValue(undefined)};
  const db={execute:jest.fn()};
  const mail=new UserMailbox(db as never,audit as never);
  function connect(send:boolean){
    db.execute.mockResolvedValue({rows:[{address:draft.sender,password_encrypted:encryptIdentity(
      JSON.stringify({type:'zoho_oauth',accountId:'123',refreshToken:'test',send}))}]});
  }
  beforeEach(()=>{
    process.env={...env,IDENTITY_ENCRYPTION_KEY:'test-only-encryption-key-at-least-32-characters',
      ZOHO_OAUTH_CLIENT_ID:'test',ZOHO_OAUTH_CLIENT_SECRET:'test',ZOHO_OAUTH_REGION:'com',
      ZOHO_OAUTH_REDIRECT_URI:'https://admin.example.com/mailbox'};
    connect(true);
    jest.spyOn(global,'fetch').mockImplementation(async url=>Response.json(String(url).includes('/token')?
      {access_token:'test'}:{status:{code:200},data:{messageId:'998'}}));
  });
  afterEach(()=>{process.env=env;jest.restoreAllMocks();jest.clearAllMocks();});
  it('binds opt-in permission to the signed state',()=>{
    const {url,state}=zohoAuthorize(admin.id,draft.sender,true);
    expect(new URL(url).searchParams.get('scope')).toContain('ZohoMail.messages.CREATE');
    expect(readZohoState(state,admin.id).send).toBe(true);
    expect(readZohoState(zohoAuthorize(admin.id,draft.sender).state,admin.id).send).toBe(false);
  });
  it.each(['compose','reply','forward'])('submits %s only to the connected account',async mode=>{
    const uid=mode==='compose'?undefined:'11.9876543210123456789';
    await expect(mail.send(admin,{...draft,mode,uid})).resolves.toEqual({sent:true});
    const [url,opts]=jest.mocked(fetch).mock.calls[1];
    expect(url).toBe('https://mail.zoho.com/api/accounts/123/messages'+(mode==='reply'?'/9876543210123456789':''));
    expect(JSON.parse(String(opts?.body))).toEqual({fromAddress:draft.sender,toAddress:draft.to,content:draft.body,
      subject:draft.subject,mailFormat:'plaintext',...(mode==='reply'?{action:'reply'}:{})});
    expect(JSON.stringify(audit.log.mock.calls)).not.toContain(draft.body);
  });
  it('blocks impersonation, lenders, and injected headers',async()=>{
    for(const user of [{...admin,supportSessionId:'support'},{...admin,roles:['LENDER']}])
      await expect(mail.send(user as AuthUser,draft)).rejects.toThrow(ForbiddenException);
    await expect(mail.send(admin,{...draft,subject:'x\r\nBcc: other@example.com'})).rejects.toThrow(BadRequestException);
    expect(db.execute).not.toHaveBeenCalled();
    await expect(mail.send(admin,{...draft,sender:'other@example.com'})).rejects.toThrow(ForbiddenException);
    connect(false);
    await expect(mail.send(admin,draft)).rejects.toThrow(ForbiddenException);
    expect(jest.mocked(fetch).mock.calls.every(([url])=>String(url).endsWith('/token'))).toBe(true);
  });
  it('does not retry an ambiguous result',async()=>{
    jest.mocked(fetch).mockResolvedValueOnce(Response.json({access_token:'test'})).mockRejectedValueOnce(new Error());
    await expect(mail.send(admin,draft)).rejects.toThrow(ServiceUnavailableException);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
