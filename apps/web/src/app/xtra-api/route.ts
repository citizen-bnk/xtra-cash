import { XTRA_API_URL } from '@/lib/config';

export function GET() {
  return Response.redirect(`${XTRA_API_URL}/`, 307);
}
