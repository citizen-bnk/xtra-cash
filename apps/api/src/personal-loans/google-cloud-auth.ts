import { createSign } from 'crypto';

type GoogleServiceAccount = { client_email?: string; private_key?: string; token_uri?: string };
let cached: { token: string; expiresAt: number } | null = null;

/** Uses the private Google service-account credential kept only in the API environment. */
export async function cloudVisionCredential(): Promise<{ kind: 'apiKey' | 'bearer'; value: string } | null> {
  const apiKey = process.env.GOOGLE_CLOUD_VISION_API_KEY?.trim();
  if (apiKey) return { kind: 'apiKey', value: apiKey };
  const raw = process.env.GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON;
  if (!raw) return null;
  if (cached && cached.expiresAt > Date.now() + 60_000) return { kind: 'bearer', value: cached.token };
  let account: GoogleServiceAccount;
  try { account = JSON.parse(raw) as GoogleServiceAccount; } catch { throw new Error('VISION_SERVICE_ACCOUNT_INVALID'); }
  if (!account.client_email || !account.private_key) throw new Error('VISION_SERVICE_ACCOUNT_INVALID');
  const now = Math.floor(Date.now() / 1000);
  const enc = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const unsigned = enc({ alg: 'RS256', typ: 'JWT' }) + '.' + enc({
    iss: account.client_email,
    scope: 'https://www.googleapis.com/auth/cloud-vision',
    aud: account.token_uri || 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  });
  const signer = createSign('RSA-SHA256'); signer.update(unsigned); signer.end();
  const assertion = unsigned + '.' + signer.sign(account.private_key, 'base64url');
  const response = await fetch(account.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error('VISION_AUTH_HTTP_' + response.status);
  const result = await response.json() as { access_token?: string; expires_in?: number };
  if (!result.access_token) throw new Error('VISION_AUTH_EMPTY_TOKEN');
  cached = { token: result.access_token, expiresAt: Date.now() + Math.max(60, result.expires_in ?? 3600) * 1000 };
  return { kind: 'bearer', value: cached.token };
}
