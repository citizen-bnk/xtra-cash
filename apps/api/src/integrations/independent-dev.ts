/** Independent hosted DEV is intentionally disjoint from both Vercel projects. */
const DEV_API_NAME = /^xtra-cash-dev-api(?:-[a-z0-9]+)*$/;
const REPO = 'citizen-bnk/xtra-cash';
const DEV_DATABASE = 'xtracash_dev';
const allowedSensitive = new Set(['JWT_SECRET', 'ADMIN_PASSWORD', 'XTRA_DEV_GATEWAY_KEY', 'XTRA_DEV_ACCESS_KEY']);
const connectionAliases = ['XTR_DATABASE_URL', 'POSTGRES_URL', 'XTR_POSTGRES_URL'] as const;

export function isIndependentDevTarget(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.XTRA_ENVIRONMENT === 'dev' || DEV_API_NAME.test(env.RENDER_SERVICE_NAME ?? '');
}

function originIsDev(raw: string | undefined, component: 'web' | 'api' | 'admin') {
  if (!raw) return false;
  try {
    const u = new URL(raw);
    const hostname = u.hostname;
    const render = new RegExp('^xtra-cash-dev-' + component + '(?:-[a-z0-9]+)*\\.onrender\\.com$');
    return u.protocol === 'https:' && !u.port && !u.username && !u.password &&
      (u.pathname === '/' || !u.pathname) && !u.search && !u.hash &&
      (render.test(hostname) || (component === 'web' && hostname === 'dev.xtra-cash.com'));
  } catch { return false; }
}

/** Validate before opening a connection or starting the HTTP server. Never log config values. */
export function assertIndependentDevRuntime(env: NodeJS.ProcessEnv = process.env, dbUrl = env.DATABASE_URL): boolean {
  if (!isIndependentDevTarget(env)) return false;
  const fail = (message: string): never => { throw new Error('Independent DEV: ' + message); };
  if (env.XTRA_ENVIRONMENT !== 'dev' || env.RENDER !== 'true' ||
      !DEV_API_NAME.test(env.RENDER_SERVICE_NAME ?? '') || env.RENDER_GIT_REPO_SLUG !== REPO ||
      env.RENDER_GIT_BRANCH !== 'develop' || env.IS_PULL_REQUEST === 'true' ||
      env.NODE_ENV !== 'production' || env.VERCEL || env.VERCEL_PROJECT_NAME) {
    fail('unverified service identity');
  }
  if (env.ENABLE_SIMULATION !== 'true' || env.ENABLE_DEMO_LOGIN !== 'false') fail('require isolated simulation and disable public demo login');
  if (!env.DATABASE_URL || dbUrl !== env.DATABASE_URL || connectionAliases.some(name => env[name])) fail('require the dedicated DATABASE_URL only');
  let target: URL;
  try { target = new URL(env.DATABASE_URL!); } catch { return fail('invalid database configuration'); }
  if (!['postgres:', 'postgresql:'].includes(target.protocol) ||
      target.hostname !== env.XTRA_DEV_DB_HOST ||
      !/^dpg-[a-z0-9-]+$/.test(target.hostname) ||
      target.pathname !== '/' + DEV_DATABASE || target.username !== DEV_DATABASE || !target.password || target.search || target.hash ||
      (target.port && target.port !== '5432')) fail('database must be the private DEV database');
  if ((env.JWT_SECRET?.length ?? 0) < 32 || (env.XTRA_DEV_GATEWAY_KEY?.length ?? 0) < 32 ||
      env.JWT_SECRET === env.XTRA_DEV_GATEWAY_KEY) fail('separate strong DEV credentials required');
  if (!originIsDev(env.PUBLIC_URL, 'api') || !originIsDev(env.CUSTOMER_APP_URL, 'web') ||
      !originIsDev(env.LENDER_APP_URL, 'web') || !originIsDev(env.ADMIN_APP_URL, 'admin') ||
      !originIsDev(env.CORS_ORIGINS, 'web') || !originIsDev(env.ADDITIONAL_CORS_ORIGINS, 'admin')) fail('all public and CORS origins must be DEV');
  if (env.ADMIN_EMAIL && env.ADMIN_EMAIL !== 'dev-admin@example.test') fail('use the dedicated synthetic administrator');
  for (const [name, value] of Object.entries(env)) {
    if (!value || allowedSensitive.has(name)) continue;
    if (/(?:SECRET|TOKEN|API_KEY|PASSWORD|PRIVATE_KEY|CREDENTIALS|CLIENT_ID)$/.test(name) ||
        /^(?:WALLET_DEPOSIT_BANK_DETAILS|MONEY_CONNECTOR_URL|IDENTITY_PROVIDER_URL|GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON|PARTNER_CORRESPONDENCE_COPY_EMAIL)$/.test(name) ||
        (/(?:_ENABLED|_ENABLE)$/.test(name) && value === 'true')) {
      fail('external integration configuration is not allowed: ' + name);
    }
  }
  return true;
}

export function independentDevSimulationEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  try { return assertIndependentDevRuntime(env); } catch { return false; }
}
