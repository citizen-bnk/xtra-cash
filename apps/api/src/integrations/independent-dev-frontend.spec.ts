import { devFrontendResponse, independentDevGatewayHeaders, isAllowedDevApi, validDevFrontend } from '../../../../packages/ui/src/independent-dev-access';

const env = {
  XTRA_ENVIRONMENT:'dev', NEXT_PUBLIC_XTRA_ENVIRONMENT:'dev',
  RENDER:'true', RENDER_SERVICE_NAME:'xtra-cash-dev-web-abc',
  RENDER_GIT_REPO_SLUG:'citizen-bnk/xtra-cash', RENDER_GIT_BRANCH:'develop', IS_PULL_REQUEST:'false',
  API_URL:'https://xtra-cash-dev-api-abc.onrender.com',
  NEXT_PUBLIC_API_ORIGIN:'https://xtra-cash-dev-api-abc.onrender.com',
  NEXT_PUBLIC_WEB_URL:'https://dev.xtra-cash.com',
  NEXT_PUBLIC_ADMIN_URL:'https://xtra-cash-dev-admin-abc.onrender.com',
  NEXT_PUBLIC_XTRA_API_URL:'https://operations.example.invalid',
  XTRA_DEV_ACCESS_KEY:'a'.repeat(32), XTRA_DEV_GATEWAY_KEY:'b'.repeat(32),
};
describe('independent DEV frontend boundary', () => {
  it('allows only gate-authenticated testers; exposes minimal health', () => {
    expect(validDevFrontend('web',env)).toBe(true);
    expect(devFrontendResponse(new Request('https://dev.xtra-cash.com/'), 'web', env)?.status).toBe(401);
    expect(devFrontendResponse(new Request('https://dev.xtra-cash.com/_dev-health'), 'web', env)?.status).toBe(200);
    expect(devFrontendResponse(new Request('https://dev.xtra-cash.com/api/auth/me',{headers:{authorization:'Basic '+btoa('dev:'+env.XTRA_DEV_ACCESS_KEY)}}), 'web', env)).toBeUndefined();
    expect(independentDevGatewayHeaders(env)).toEqual({'x-xtra-dev-gateway':env.XTRA_DEV_GATEWAY_KEY});
  });
  it('will not forward server credentials to production or an unverified target', () => {
    expect(isAllowedDevApi('https://api.xtra-cash.com')).toBe(false);
    expect(isAllowedDevApi('https://xtra-cash-dev-api.onrender.com.evil.invalid')).toBe(false);
    expect(() => independentDevGatewayHeaders({...env,API_URL:'https://api.xtra-cash.com'})).toThrow();
    expect(devFrontendResponse(new Request('https://dev.xtra-cash.com/_dev-health'), 'web', {...env,RENDER_GIT_BRANCH:'main'})?.status).toBe(503);
    expect(validDevFrontend('web',{...env,NEXT_PUBLIC_WEB_URL:'https://xtra-cash.com'})).toBe(false);
    expect(independentDevGatewayHeaders({NODE_ENV:'production'})).toEqual({});
  });
});
