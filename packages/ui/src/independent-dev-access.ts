/** Server-only, no provider secrets ever exposed through NEXT_PUBLIC variables. */
const prefix = 'xtra-cash-dev-';
export type DevFrontend = 'web' | 'admin';
const matchesService = (name: string | undefined, part: DevFrontend) => new RegExp('^' + prefix + part + '(?:-[a-z0-9]+)*$').test(name ?? '');
type Env = Record<string, string | undefined>;

export function isDevFrontend(env: Env = process.env): boolean {
  return env.XTRA_ENVIRONMENT === 'dev' || env.NEXT_PUBLIC_XTRA_ENVIRONMENT === 'dev' ||
    matchesService(env.RENDER_SERVICE_NAME, 'web') || matchesService(env.RENDER_SERVICE_NAME, 'admin');
}
function isAllowedDevOrigin(raw: string | undefined, component: 'web' | 'api' | 'admin'): boolean {
  if (!raw) return false;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && !u.port && !u.username && !u.password && !u.search && !u.hash &&
      (u.pathname === '/' || !u.pathname) && (new RegExp('^xtra-cash-dev-' + component + '(?:-[a-z0-9]+)*\\.onrender\\.com$').test(u.hostname) || (component === 'web' && u.hostname === 'dev.xtra-cash.com'));
  } catch { return false; }
}
export const isAllowedDevApi = (raw: string | undefined) => isAllowedDevOrigin(raw, 'api');
export function validDevFrontend(component: DevFrontend, env: Env = process.env): boolean {
  return env.XTRA_ENVIRONMENT === 'dev' && env.NEXT_PUBLIC_XTRA_ENVIRONMENT === 'dev' &&
    env.RENDER === 'true' && matchesService(env.RENDER_SERVICE_NAME, component) &&
    env.RENDER_GIT_REPO_SLUG === 'citizen-bnk/xtra-cash' && env.RENDER_GIT_BRANCH === 'develop' &&
    env.IS_PULL_REQUEST !== 'true' && !env.VERCEL &&
    (env.XTRA_DEV_ACCESS_KEY?.length ?? 0) >= 32 && /^[\x21-\x7e]+$/.test(env.XTRA_DEV_ACCESS_KEY ?? '') &&
    (env.XTRA_DEV_GATEWAY_KEY?.length ?? 0) >= 32 && env.XTRA_DEV_GATEWAY_KEY !== env.XTRA_DEV_ACCESS_KEY &&
    isAllowedDevApi(env.API_URL) && isAllowedDevOrigin(env.NEXT_PUBLIC_WEB_URL, 'web') &&
    (component !== 'web' || (isAllowedDevOrigin(env.NEXT_PUBLIC_ADMIN_URL, 'admin') &&
      env.NEXT_PUBLIC_API_ORIGIN === env.API_URL &&
      env.NEXT_PUBLIC_XTRA_API_URL === 'https://operations.example.invalid'));
}
function constantTimeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return difference === 0;
}
export function devFrontendResponse(req: Request, component: DevFrontend, env: Env = process.env): Response | undefined {
  if (!isDevFrontend(env)) return undefined;
  const headers = { 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow' };
  if (!validDevFrontend(component, env)) return new Response('DEV configuration unavailable', { status: 503, headers });
  if (new URL(req.url).pathname === '/_dev-health' && ['GET', 'HEAD'].includes(req.method)) return new Response('DEV frontend ready', { status: 200, headers });
  const expected = 'Basic ' + btoa('dev:' + env.XTRA_DEV_ACCESS_KEY!);
  if (!constantTimeEqual(req.headers.get('authorization') || '', expected)) {
    return new Response('Authorized DEV testers only', { status: 401, headers: { ...headers, 'www-authenticate': 'Basic realm="XTRA-CASH DEV", charset="UTF-8"' } });
  }
  return undefined;
}
export function independentDevGatewayHeaders(env: Env = process.env): Record<string,string> {
  if (!isDevFrontend(env)) return {};
  if (!validDevFrontend('web', env) && !validDevFrontend('admin', env)) throw new Error('DEV gateway unavailable');
  return { 'x-xtra-dev-gateway': env.XTRA_DEV_GATEWAY_KEY! };
}
