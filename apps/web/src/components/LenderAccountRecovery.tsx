'use client';
import Link from 'next/link';
import { Alert, Button, Card, useAction, useAuth } from '@xtra/ui';

export function LenderAccountRecovery() {
  const { me, client } = useAuth();
  const change = useAction(async () => {
    // Require the server to clear the cookie before navigating to sign-in.
    // The shared logout helper deliberately tolerates network errors.
    await client.request('POST', '/auth/logout', {});
    window.location.replace('/login?next=' + encodeURIComponent(window.location.pathname + window.location.search));
  });
  return <Card className="mx-auto my-8 max-w-md space-y-4 p-5">
    <h1 className="text-xl font-bold">Use your lender account</h1>
    <p className="break-words text-sm text-muted">{me?.email ? `You’re signed in as ${me.email}. ` : ''}This account isn’t linked to a lender organisation. Sign in with the account used for your lender invitation.</p>
    {change.error && <Alert tone="red">We couldn’t sign you out. Check your connection and try again.</Alert>}
    <Button loading={change.loading} onClick={() => void change.run()}>Sign in with another account</Button>
    <Link className="block text-sm font-semibold text-brand-purple underline" href="/app">Continue to my app</Link>
  </Card>;
}
