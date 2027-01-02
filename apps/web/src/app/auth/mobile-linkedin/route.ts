import { NextRequest } from 'next/server';

export function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const state = params.get('state');
  const code = params.get('code');
  const callback = new URL('xtracash://linkedin-sign-in');
  if (state && /^[A-Za-z0-9_-]{43}$/.test(state) && code && code.length <= 3000 && !params.has('error')) {
    callback.searchParams.set('state', state);
    callback.searchParams.set('code', code);
  } else {
    callback.searchParams.set('error', 'cancelled');
  }
  return new Response(null, {
    status: 302,
    headers: { Location: callback.href, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' },
  });
}
