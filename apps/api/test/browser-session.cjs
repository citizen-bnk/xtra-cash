// Exercises the browser proxy with mocked upstream responses, never a deployed API.
const assert = require('node:assert/strict'), fs = require('node:fs'), ts = require('typescript'), Module = require('node:module'), path = require('node:path');
process.env.NODE_ENV = 'production';
const file = path.resolve(__dirname, '../../../packages/ui/src/api-proxy.ts');
const compiled = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const mod = new Module(file); mod.filename = file; mod.paths = module.paths; mod._compile(compiled, file);
const { proxy } = mod.exports;
const origin = 'https://xtra.example';
const ctx = route => ({ params: Promise.resolve({ path: route.split('/') }) });
const req = (route, method, body, headers = {}) => new Request(`${origin}/api/${route}`, { method, headers: { origin, 'content-type': 'application/json', ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
async function main() {
  const fetchOriginal = global.fetch;
  try {
    let calls = 0, auth;
    global.fetch = async (url, options) => { calls++; auth = options.headers.get('authorization'); return Response.json({ user: { id: 'test' }, accessToken: 'private-access-test', refreshToken: 'private-refresh-test' }); };
    const bad = await proxy(req('auth/login', 'POST', {}, { origin: 'https://evil.example' }), ctx('auth/login'));
    assert.equal(bad.status, 403); assert.equal(calls, 0);
    const login = await proxy(req('auth/login', 'POST', {}), ctx('auth/login'));
    const body = await login.json(); assert.equal(body.accessToken, undefined); assert.equal(body.refreshToken, undefined);
    const cookies = login.headers.get('set-cookie'); assert(cookies.includes('__Host-xtra-access')); assert(cookies.includes('HttpOnly')); assert(cookies.includes('Secure')); assert(cookies.includes('SameSite=Lax'));
    global.fetch = async (url, options) => { auth = options.headers.get('authorization'); return Response.json({ id: 'test' }); };
    await proxy(req('me', 'GET', undefined, { cookie: '__Host-xtra-access=private-access-test' }), ctx('me'));
    assert.equal(auth, 'Bearer private-access-test');
    global.fetch = async (url, options) => {
      if (String(url).endsWith('/auth/refresh')) return Response.json({ accessToken: 'rotated-access', refreshToken: 'rotated-refresh' });
      return options.headers.get('authorization') === 'Bearer rotated-access' ? Response.json({ id: 'test' }) : Response.json({}, { status: 401 });
    };
    const rotated = await proxy(req('me', 'GET', undefined, { cookie: '__Host-xtra-access=expired; __Host-xtra-refresh=previous-refresh' }), ctx('me'));
    assert.equal(rotated.status, 200); assert(rotated.headers.get('set-cookie').includes('rotated-access'));
    const logout = await proxy(req('auth/logout', 'POST', {}, { cookie: '__Host-xtra-refresh=rotated-refresh' }), ctx('auth/logout'));
    assert(logout.headers.get('set-cookie').includes('Max-Age=0'));
    // A subsequent account must replace both cookies, and requests without
    // those cookies must never fall back to the previous user's identity.
    global.fetch = async () => Response.json({ accessToken: 'lender-access', refreshToken: 'lender-refresh' });
    const secondLogin = await proxy(req('auth/login', 'POST', {}), ctx('auth/login'));
    assert(secondLogin.headers.get('set-cookie').includes('lender-access'));
    assert(secondLogin.headers.get('set-cookie').includes('lender-refresh'));
    assert(!secondLogin.headers.get('set-cookie').includes('rotated-access'));
    global.fetch = async (url, options) => {
      auth = options.headers.get('authorization');
      return auth === 'Bearer lender-access' ? Response.json({ id: 'lender' }) : Response.json({}, { status: 401 });
    };
    const lender = await proxy(req('me', 'GET', undefined, { cookie: '__Host-xtra-access=lender-access' }), ctx('me'));
    assert.equal((await lender.json()).id, 'lender');
    const signedOut = await proxy(req('me', 'GET'), ctx('me'));
    assert.equal(signedOut.status, 401); assert.equal(auth, null);
    calls = 0;
    global.fetch = async () => { calls++; return new Response('The deployment is currently unavailable SERVICE_UNAVAILABLE internal-request-id', { status: 503 }); };
    const unavailable = await proxy(req('personal-loans/verification', 'POST', {}), ctx('personal-loans/verification'));
    assert.equal(calls, 1); assert.equal(unavailable.status, 503); assert(unavailable.headers.get('content-type').includes('application/json'));
    assert(!(await unavailable.text()).includes('internal-request-id')); assert.equal(unavailable.headers.get('retry-after'), '5');
    calls = 0;
    global.fetch = async () => ++calls === 1 ? new Response('Unavailable', { status: 503 }) : Response.json({ ok: true });
    const recovered = await proxy(req('me', 'GET'), ctx('me'));
    assert.equal(recovered.status, 200); assert.equal(calls, 2);
    const clientFile = path.resolve(__dirname, '../../../packages/shared/src/client.ts');
    const clientModule = new Module(clientFile); clientModule.filename = clientFile; clientModule.paths = module.paths;
    clientModule._compile(ts.transpileModule(fs.readFileSync(clientFile, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, clientFile);
    const { XtraClient } = clientModule.exports;
    const options = { baseUrl: origin, tokens: { get: () => null, set: () => undefined } };
    const platform = new XtraClient({ ...options, fetchImpl: async () => new Response('SERVICE_UNAVAILABLE private-platform-id', { status: 503 }) });
    await assert.rejects(platform.request('POST', '/personal-loans/applications', {}), e => e.status === 503 && !e.message.includes('private-platform-id') && e.message.includes('temporarily unavailable'));
    const interrupted = new XtraClient({ ...options, fetchImpl: async () => { throw Error('private-network-details'); } });
    await assert.rejects(interrupted.request('POST', '/personal-loans/applications', {}), e => e.status === 0 && e.message.includes('Connection interrupted') && !e.message.includes('private-network-details'));
    console.log('PASS: same-origin CSRF enforcement, HttpOnly/Secure session cookies, no tokens in browser response, server-side Authorization, automatic refresh and logout cookie removal.');
  } finally { global.fetch = fetchOriginal; }
}
main().catch(e => { console.error(e); process.exitCode = 1; });
