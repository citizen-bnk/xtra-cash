import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { secretHash } from '../auth/identity-crypto';

// Only configured Zoho regions are used. Never trust an accounts-server
// supplied in the callback to select a token endpoint.
const regions = new Set(['com', 'eu', 'in', 'com.au', 'ca', 'jp', 'sa']);
function config() {
  const region = process.env.ZOHO_OAUTH_REGION || 'com';
  const clientId = process.env.ZOHO_OAUTH_CLIENT_ID;
  const clientSecret = process.env.ZOHO_OAUTH_CLIENT_SECRET;
  const redirect = process.env.ZOHO_OAUTH_REDIRECT_URI;
  if (!regions.has(region) || !clientId || !clientSecret || !redirect) return null;
  try {
    const url = new URL(redirect);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return null;
  } catch { return null; }
  return { clientId, clientSecret, redirect, accounts: 'https://accounts.zoho.' + region,
    mail: 'https://mail.zoho.' + region };
}
export const zohoOAuthReady = () => !!config();
function required() {
  const c = config();
  if (!c) throw new ServiceUnavailableException('Zoho sign-in has not been configured by the platform administrator.');
  return c;
}
export function zohoAuthorize(userId: string, address: string, send = false) {
  const c = required();
  const payload = Buffer.from(JSON.stringify({ userId, address, send, nonce: randomBytes(18).toString('hex'),
    expires: Date.now() + 10 * 60_000 })).toString('base64url');
  const state = payload + '.' + secretHash(payload);
  const url = new URL(c.accounts + '/oauth/v2/auth');
  url.search = new URLSearchParams({ client_id: c.clientId, response_type: 'code',
    redirect_uri: c.redirect, scope: 'ZohoMail.accounts.READ,ZohoMail.folders.READ,ZohoMail.messages.READ' + (send ? ',ZohoMail.messages.CREATE' : ''),
    access_type: 'offline', prompt: 'consent', state }).toString();
  return { url: url.toString(), state };
}
export function readZohoState(state: string, userId: string) {
  const [payload, signature, extra] = state.split('.');
  if (!payload || !signature || extra || !/^[a-f0-9]{64}$/.test(signature) ||
      !timingSafeEqual(Buffer.from(signature), Buffer.from(secretHash(payload))))
    throw new BadRequestException('Zoho sign-in expired. Start again.');
  let data: { userId: string; address: string; send?: boolean; expires: number };
  try { data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')); }
  catch { throw new BadRequestException('Invalid sign-in state.'); }
  if (data.userId !== userId || !Number.isFinite(data.expires) || data.expires < Date.now())
    throw new BadRequestException('Zoho sign-in expired. Start again.');
  return {address:data.address, send:data.send===true};
}
export function verifyZohoState(state:string,userId:string) {
  return readZohoState(state,userId).address;
}
type Tokens = { scope?: string; access_token?: string; refresh_token?: string; error?: string };
async function tokenRequest(params: Record<string, string>): Promise<Tokens> {
  const c = required();
  const response = await fetch(c.accounts + '/oauth/v2/token', { method: 'POST',
    body: new URLSearchParams({ ...params, client_id: c.clientId, client_secret: c.clientSecret }),
    signal: AbortSignal.timeout(12000), redirect: 'error' });
  const data = await response.json() as Tokens;
  if (!response.ok || !data.access_token || data.error)
    throw new BadRequestException('Zoho authorization expired or was denied. Connect again.');
  return data;
}
export const exchangeZohoCode = (code: string) => tokenRequest({ grant_type: 'authorization_code',
  code, redirect_uri: required().redirect });
export const refreshZohoToken = (refresh: string) => tokenRequest({ grant_type: 'refresh_token', refresh_token: refresh });
export async function zohoGet<T>(path: string, token: string): Promise<T> {
  if (!/^\/api\/accounts(?:\/[0-9]+)*(?:\/(?:folders|messages|view|content|[0-9]+))*(?:\?[a-zA-Z0-9=&]+)?$/.test(path))
    throw new Error('Invalid Zoho API path');
  const response = await fetch(required().mail + path, { headers: { Authorization: 'Zoho-oauthtoken ' + token,
    Accept: 'application/json' }, signal: AbortSignal.timeout(12000), redirect: 'error' });
  const body = await response.json() as { status?: { code?: number }; data: T };
  if (!response.ok || body.status?.code !== 200) throw new ServiceUnavailableException('Zoho Mail could not be reached. Reconnect or try again.');
  return body.data;
}

export async function zohoSend(accountId:string,token:string,
  message:{fromAddress:string;toAddress:string;subject:string;content:string},replyId?:string) {
  if(!/^\d+$/.test(accountId) || (replyId!==undefined&&!/^\d+$/.test(replyId)))
    throw new BadRequestException('Invalid message.');
  const endpoint=required().mail+'/api/accounts/'+accountId+'/messages'+(replyId?'/'+replyId:'');
  const result=await fetch(endpoint,{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
    headers:{Authorization:'Zoho-oauthtoken '+token,'Content-Type':'application/json',Accept:'application/json'},
    body:JSON.stringify({...message,mailFormat:'plaintext',...(replyId?{action:'reply'}:{})})
  }).catch(()=>null);
  const body=await result?.json().catch(()=>null) as {status?:{code?:number};data?:{messageId?:string}}|null;
  if(result?.status===401||result?.status===403||body?.status?.code===401||body?.status?.code===403)
    throw new BadRequestException('Reconnect Zoho and approve sending before trying again.');
  if(result?.status===400||body?.status?.code===400)
    throw new BadRequestException('Zoho declined this message. Check the recipient and sender address.');
  if(!result?.ok||body?.status?.code!==200)
    throw new ServiceUnavailableException('Delivery is uncertain. Check Sent in Zoho before retrying.');
  return body.data?.messageId;
}
