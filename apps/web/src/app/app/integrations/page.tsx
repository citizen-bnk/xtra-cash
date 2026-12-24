'use client';

import { useState } from 'react';
import { Link2, ShieldCheck, Unplug } from 'lucide-react';
import { Alert, Button, Card, PageHeader, useApi, useAuth } from '@xtra/ui';

type MoyaLink = { id: string; externalContact: string; linkedAt: string; expiresAt: string; outreachEnabled: boolean };

export default function IntegrationsPage() {
  const { client } = useAuth();
  const links = useApi(c => c.request<MoyaLink[]>('GET', '/me/chat-links/moya'));
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function createCode() {
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await client.request<{ code: string }>('POST', '/me/chat-links/moya/code', {});
      setCode(result.code);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not create a link code.'); }
    finally { setBusy(false); }
  }

  async function revoke() {
    setBusy(true); setError(''); setNotice('');
    try {
      await client.request('DELETE', '/me/chat-links/moya');
      setCode(''); setNotice('Moya chat access removed.'); await links.reload();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not remove access.'); }
    finally { setBusy(false); }
  }

  async function setOutreach(enabled: boolean) {
    setBusy(true); setError(''); setNotice('');
    try {
      await client.request('POST', '/me/chat-links/moya/outreach', { enabled });
      setNotice(enabled ? 'Moya promotional follow-ups are on.' : 'Moya promotional follow-ups are off.');
      await links.reload();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not update Moya promotions.'); }
    finally { setBusy(false); }
  }

  return <div className="space-y-4">
    <PageHeader title="Connected services" subtitle="Control which conversations can read your XTRA-CASH status." />
    {error && <Alert tone="red">{error}</Alert>}{notice && <Alert tone="green">{notice}</Alert>}
    <Card className="space-y-4 border-violet-100">
      <div className="flex items-start gap-3"><span className="grid h-11 w-11 place-items-center rounded-xl bg-violet-100 text-violet-800"><Link2 size={20}/></span><div><h2 className="font-bold">Moya chat</h2><p className="text-sm text-muted">Ask about verification, documents, your latest application and wallet status in XTRA-CHAT.</p></div></div>
      <Alert tone="blue">Sign in here first, then send your one-time code to the XTRA-CASH chat in Moya. Only send the code to the official chat. Linking gives this conversation read-only access to a basic account summary for 30 days. The AI service may process that summary to answer your questions. You can remove access here at any time.</Alert>
      <Button loading={busy} onClick={() => void createCode()}>Create one-time link code</Button>
      {code && <div className="rounded-xl border border-violet-200 bg-violet-50 p-4"><p className="text-xs font-bold uppercase text-violet-900">Send this exact message in Moya within 10 minutes</p><p className="mt-2 select-all break-all font-mono text-xl font-bold text-violet-950">{code}</p><Button variant="secondary" className="mt-3" onClick={() => void navigator.clipboard.writeText(code)}>Copy message</Button><p className="mt-2 text-xs text-muted">Do not share this code with anyone else. Creating another code cancels this one.</p></div>}
      <div className="border-t border-violet-100 pt-4"><div className="flex items-center gap-2"><h3 className="flex flex-1 items-center gap-2 font-bold"><ShieldCheck size={18}/>Linked conversations</h3><Button variant="secondary" size="sm" onClick={() => void links.reload()}>Refresh</Button></div>{links.loading ? <p className="mt-2 text-sm text-muted">Loading…</p> : links.data?.length ? <div className="mt-2 space-y-2">{links.data.map(link => <div key={link.id} className="rounded-xl border border-violet-100 p-3 text-sm"><b>{link.externalContact}</b><p className="text-xs text-muted">Access expires {new Date(link.expiresAt).toLocaleDateString('en-ZA')} · Promotions {link.outreachEnabled ? 'on' : 'off'}</p></div>)}</div> : <p className="mt-2 text-sm text-muted">No Moya conversations linked yet.</p>}{Boolean(links.data?.length) && <><p className="mt-3 text-xs text-muted">Optional campaign follow-ups require your marketing preference and separate Moya permission. You can also send STOP in Moya at any time.</p><div className="mt-2 flex flex-wrap gap-2"><Button variant="secondary" loading={busy} onClick={() => void setOutreach(!links.data?.some(link => link.outreachEnabled))}>{links.data?.some(link => link.outreachEnabled) ? 'Turn off Moya promotions' : 'Allow Moya promotions'}</Button><Button variant="secondary" loading={busy} onClick={() => void revoke()}><Unplug size={16} className="mr-2"/>Remove Moya access</Button></div></>}</div>
    </Card>
  </div>;
}
