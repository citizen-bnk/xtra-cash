import { assertIndependentDevRuntime, independentDevSimulationEnabled } from './independent-dev';
import { isSimulationEnabled } from './simulation';

const configured = (): NodeJS.ProcessEnv => ({
  NODE_ENV: 'production', XTRA_ENVIRONMENT: 'dev', RENDER: 'true',
  RENDER_SERVICE_NAME: 'xtra-cash-dev-api', RENDER_GIT_REPO_SLUG: 'citizen-bnk/xtra-cash',
  RENDER_GIT_BRANCH: 'develop', IS_PULL_REQUEST: 'false',
  DATABASE_URL: 'postgresql://xtracash_dev:synthetic@dpg-test123-a:5432/xtracash_dev',
  XTRA_DEV_DB_HOST: 'dpg-test123-a', ENABLE_SIMULATION: 'true', ENABLE_DEMO_LOGIN: 'false',
  JWT_SECRET: 'a'.repeat(32), XTRA_DEV_GATEWAY_KEY: 'b'.repeat(32),
  PUBLIC_URL: 'https://xtra-cash-dev-api.onrender.com',
  CUSTOMER_APP_URL: 'https://dev.xtra-cash.com', LENDER_APP_URL: 'https://dev.xtra-cash.com',
  ADMIN_APP_URL: 'https://xtra-cash-dev-admin.onrender.com',
  CORS_ORIGINS: 'https://dev.xtra-cash.com', ADDITIONAL_CORS_ORIGINS: 'https://xtra-cash-dev-admin.onrender.com',
  ADMIN_EMAIL: 'dev-admin@example.test',
});

describe('independent DEV safety boundary', () => {
  it('enables simulation only for the isolated DEV service and database', () => {
    expect(assertIndependentDevRuntime(configured())).toBe(true);
    expect(isSimulationEnabled(configured())).toBe(true);
    expect(isSimulationEnabled({NODE_ENV:'production', ENABLE_SIMULATION:'true'})).toBe(false);
    expect(isSimulationEnabled({NODE_ENV:'production', XTRA_ENVIRONMENT:'uat', VERCEL_PROJECT_NAME:'xtra-cash-uat-api', ENABLE_SIMULATION:'true'})).toBe(true);
  });
  it.each([
    { RENDER_SERVICE_NAME: 'xtra-cash-api' }, { RENDER_GIT_BRANCH: 'main' },
    { XTRA_ENVIRONMENT: 'production' }, { IS_PULL_REQUEST: 'true' }, { VERCEL: '1' },
    { DATABASE_URL: 'postgresql://xtracash_dev:synthetic@dpg-test123-a/xtracash' },
    { DATABASE_URL: 'postgresql://xtracash_dev:synthetic@live.example.invalid/xtracash_dev' },
    { XTR_DATABASE_URL: 'postgresql://someone@localhost/test' },
    { CUSTOMER_APP_URL: 'https://xtra-cash.com' },
    { ADDITIONAL_CORS_ORIGINS: 'https://admin.xtra-cash.com' },
    { MONEY_CONNECTOR_TOKEN: 'synthetic-forbidden' }, { RESEND_API_KEY: 'synthetic-forbidden' },
    { CRON_SECRET: 'synthetic-forbidden' }, { XTRA_CHAT_MOYA_API_TOKEN: 'synthetic-forbidden' },
    { PERSONAL_AGREEMENTS_ENABLED:'true' }, { ENABLE_DEMO_LOGIN:'true' },
    { ADMIN_EMAIL: 'someone@example.com' }, { XTRA_DEV_GATEWAY_KEY: 'short' },
  ])('fails closed for invalid or external config %#', overrides => {
    const env = {...configured(), ...overrides};
    expect(() => assertIndependentDevRuntime(env)).toThrow();
    expect(independentDevSimulationEnabled(env)).toBe(false);
  });
  it('refuses a different database connection even with otherwise valid DEV settings', () => {
    expect(() => assertIndependentDevRuntime(configured(), 'postgresql://other@localhost/production')).toThrow();
  });
});
