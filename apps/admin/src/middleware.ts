import { NextResponse, type NextRequest } from 'next/server';
import { devFrontendResponse, isDevFrontend } from '@xtra/ui/src/independent-dev-access';

export function middleware(request: NextRequest) {
  const denied = devFrontendResponse(request, 'admin');
  if (denied) return denied;
  const response = NextResponse.next();
  if (isDevFrontend()) {
    response.headers.set('X-Robots-Tag', 'noindex, nofollow');
    response.headers.set('Cache-Control', 'no-store');
  }
  return response;
}
