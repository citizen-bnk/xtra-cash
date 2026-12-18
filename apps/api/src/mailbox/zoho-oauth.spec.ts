import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { verifyZohoState, zohoAuthorize, zohoOAuthReady } from './zoho-oauth';

describe('Zoho mailbox authorization', () => {
  const env = process.env;
  beforeEach(() => {
    process.env = { ...env, IDENTITY_ENCRYPTION_KEY: 'test-only-encryption-key-at-least-32-characters',
      ZOHO_OAUTH_CLIENT_ID: 'test-client', ZOHO_OAUTH_CLIENT_SECRET: 'test-secret',
      ZOHO_OAUTH_REDIRECT_URI: 'https://admin.example.com/mailbox', ZOHO_OAUTH_REGION: 'com' };
  });
  afterEach(() => { process.env = env; });
  it('requests read-only offline access and binds state to the XTRA-CASH user', () => {
    const { url, state } = zohoAuthorize('user-a', 'person@example.com');
    const parsed = new URL(url);
    expect(parsed.origin).toBe('https://accounts.zoho.com');
    expect(parsed.searchParams.get('scope')).toBe('ZohoMail.accounts.READ,ZohoMail.folders.READ,ZohoMail.messages.READ');
    expect(parsed.searchParams.get('access_type')).toBe('offline');
    expect(verifyZohoState(state, 'user-a')).toBe('person@example.com');
    expect(() => verifyZohoState(state, 'user-b')).toThrow(BadRequestException);
    expect(() => verifyZohoState(state + 'a', 'user-a')).toThrow(BadRequestException);
  });
  it('does not offer sign-in without a configured client', () => {
    delete process.env.ZOHO_OAUTH_CLIENT_SECRET;
    expect(zohoOAuthReady()).toBe(false);
    expect(() => zohoAuthorize('user-a', 'person@example.com')).toThrow(ServiceUnavailableException);
  });
});
