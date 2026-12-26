'use client';
import Link from 'next/link';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, Check, ChevronRight, Copy, MessageCircle, MoreHorizontal, Search, Send, ShieldAlert, Sparkles, Wifi } from 'lucide-react';
import { Alert, Button, Card, Field, Input, Loading, PageHeader, useApi, useClient } from '@xtra/ui';

type ProviderStatus = { provider: string; status: string; statusDetail: string | null; lastStatusAt: string | null; lastInboundAt: string | null; inboundCount: number; failureCount: number; replyFailureCount: number; liveConversations: number; linkedUsers: number; messages24h: number; configured: boolean; outboundConfigured?: boolean; autoReplyEnabled?: boolean; providerLatencyMs?: number | null; unansweredCount?: number | null };
type Conversation = { id: string; provider: string; externalContact: string; source: 'LIVE' | 'TEST'; state: string; lastMessageAt: string; messageCount: number; lastMessage: string | null; draftService?: string | null; draftStep?: string | null; draftEmail?: string | null; draftAmountCents?: number | null; draftTermMonths?: number | null; draftPurpose?: string | null; applicationId?: string | null };
type ChatMessage = { id: string; direction: string; type: string; content: string; source: string; deliveryStatus: string; occurredAt: string };
const fmt = (date?: string | null) => date ? new Date(date).toLocaleString('en-ZA', { dateStyle: 'short', timeStyle: 'short' }) : 'Not reported';

export default function ChatIntegrationsPage() {
  const client = useClient();
  const [source, setSource] = useState<'ALL' | 'LIVE' | 'TEST'>('ALL');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [messageWindow, setMessageWindow] = useState<'24h' | 'all'>('24h');
  const [copiedSender, setCopiedSender] = useState('');
  const [replyText, setReplyText] = useState('');
  const [provider, setProvider] = useState('moya');
  const [testMessage, setTestMessage] = useState('Hi, I need help with my XTRA-CASH account.');
  const [testRecipient, setTestRecipient] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [insights, setInsights] = useState('');
  const [insightsBusy, setInsightsBusy] = useState(false);
  useEffect(() => { const query = new URLSearchParams(window.location.search); const sender = query.get('sender'); const conversation = query.get('conversation'); if (sender) setSearch(sender); if (conversation) setSelectedId(conversation); }, []);
  const analyzedMessage = useRef('');
  const overview = useApi(c => c.request<ProviderStatus[]>('GET', '/admin/chat-integrations/overview'));
  const conversations = useApi(c => c.request<Conversation[]>('GET', '/admin/chat-integrations/conversations?' + new URLSearchParams({ source, q: search, limit: '100' })), [source, search]);
  const messages = useApi(c => selectedId ? c.request<ChatMessage[]>('GET', `/admin/chat-integrations/conversations/${selectedId}/messages${messageWindow === '24h' ? '?hours=24' : ''}`) : Promise.resolve([]), [selectedId, messageWindow]);
  const selected = useMemo(() => conversations.data?.find(item => item.id === selectedId), [conversations.data, selectedId]);
  const moyaLiveReady = Boolean(overview.data?.find(item => item.provider === 'moya')?.outboundConfigured);
  const refresh = async () => { await Promise.all([overview.reload(), conversations.reload(), selectedId ? messages.reload() : Promise.resolve()]); };
  useEffect(() => {
    const timer = window.setInterval(() => { void refresh(); }, 30_000);
    return () => window.clearInterval(timer);
  }, [selectedId, source, search, messageWindow]);

  const latestMessageId = messages.data?.at(-1)?.id;
  useEffect(() => {
    setInsights(''); analyzedMessage.current = '';
  }, [selectedId]);
  useEffect(() => {
    if (!selectedId || !latestMessageId || selected?.provider !== 'moya' || selected.source !== 'LIVE' || !['HUMAN_ACTIVE', 'NEEDS_HUMAN'].includes(selected.state) || analyzedMessage.current === latestMessageId) return;
    let active = true;
    analyzedMessage.current = latestMessageId;
    setInsightsBusy(true);
    client.request<{ insights: string }>('POST', `/admin/chat-integrations/conversations/${selectedId}/insights`, {})
      .then(result => { if (active) setInsights(result.insights); })
      .catch(() => { if (active) { analyzedMessage.current = ''; setInsights('Insights are unavailable right now. Review the conversation and try again.'); } })
      .finally(() => { if (active) setInsightsBusy(false); });
    return () => { active = false; };
  }, [client, selectedId, selected?.state, selected?.provider, selected?.source, latestMessageId]);

  async function refreshInsights() {
    if (!selectedId) return;
    setInsightsBusy(true);
    try { const result = await client.request<{ insights: string }>('POST', `/admin/chat-integrations/conversations/${selectedId}/insights`, {}); setInsights(result.insights); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not prepare advice.'); }
    finally { setInsightsBusy(false); }
  }

  async function copySender(value: string) {
    try { await navigator.clipboard.writeText(value); setCopiedSender(value); window.setTimeout(() => setCopiedSender(''), 1800); }
    catch { setError('Could not copy sender details from this browser.'); }
  }

  async function submitTest(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      await client.request('POST', '/admin/chat-integrations/test', { provider, message: testMessage });
      setNotice('Test event recorded. It did not contact the provider or a customer.');
      await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not record the test event.'); }
    finally { setBusy(false); }
  }

  async function sendMoyaTest() {
    setBusy(true); setError(''); setNotice('');
    try {
      await client.request('POST', '/admin/chat-integrations/moya-live-test', { to: testRecipient, message: testMessage });
      setNotice('Moya accepted the live test message for delivery.');
      await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not send the Moya test message.'); }
    finally { setBusy(false); }
  }

  async function sendHumanReply(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedId || !replyText.trim()) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await client.request('POST', `/admin/chat-integrations/conversations/${selectedId}/reply`, { message: replyText });
      setReplyText(''); setNotice('Reply sent. This conversation is now with the human support team.'); await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not send this reply.'); }
    finally { setBusy(false); }
  }

  async function setConversationMode(id: string, mode: 'takeover' | 'resume-ai') {
    setBusy(true); setError(''); setNotice('');
    try {
      await client.request('POST', `/admin/chat-integrations/conversations/${id}/${mode}`, {});
      setNotice(mode === 'takeover' ? 'Human takeover enabled. The AI will pause for this sender.' : 'AI replies resumed for this sender.');
      await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not update this conversation.'); }
    finally { setBusy(false); }
  }

  return <div className="space-y-4">
    <PageHeader title="Chat integrations" subtitle="Monitor partner channels and review customer chat history." actions={<Button variant="secondary" onClick={() => void refresh()}><Activity className="mr-2 h-4 w-4"/>Refresh</Button>} />
    <Alert tone="amber">Moya chat asks one question at a time. Account details are available only after the customer links their signed-in XTRA-CASH account. Human takeover pauses AI for 30 minutes after the last staff action. During takeover, the staff copilot suggests replies for review.</Alert>
    {notice && <Alert tone="green">{notice}</Alert>}{error && <Alert tone="red">{error}</Alert>}

    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {(overview.data ?? []).filter(x => ['moya','whatsapp','rapidpro','infobip'].includes(x.provider)).map(item => {
        const stale = Boolean(item.lastStatusAt && Date.now() - new Date(item.lastStatusAt).getTime() > 10 * 60_000);
        const inboundRecently = Boolean(item.lastInboundAt && Date.now() - new Date(item.lastInboundAt).getTime() <= 10 * 60_000);
        const label = !item.configured ? 'Setup needed' : item.status === 'OFFLINE' ? 'Integration offline' : item.status === 'DEGRADED' ? 'Degraded' : item.status === 'ONLINE' ? stale ? 'Status stale' : 'Online' : inboundRecently ? 'Receiving messages' : item.lastInboundAt ? 'No recent inbound' : 'Awaiting first message';
        const good = item.configured && ((item.status === 'ONLINE' && !stale) || (item.status !== 'OFFLINE' && item.status !== 'DEGRADED' && inboundRecently));
        return <Card key={item.provider} className="p-3"><div className="flex items-center gap-2"><span className={`grid h-9 w-9 place-items-center rounded-xl ${good ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'}`}><Wifi size={17}/></span><div className="min-w-0 flex-1"><b className="block capitalize">{item.provider}</b><span className={`text-xs font-semibold ${good ? 'text-emerald-700' : 'text-amber-800'}`}>{label}</span></div></div><div className="mt-3 grid grid-cols-3 gap-2 text-xs"><Link href={`/chat-integrations/records/${item.provider}/messages`} className="rounded p-1 hover:bg-violet-50 focus-visible:outline"><span className="text-muted">Messages · 24h</span><b className="block text-violet-700 underline">{item.messages24h}</b></Link><Link href={`/chat-integrations/records/${item.provider}/senders`} className="rounded p-1 hover:bg-violet-50 focus-visible:outline"><span className="text-muted">Senders</span><b className="block text-violet-700 underline">{item.liveConversations} <span className="text-emerald-700">({item.linkedUsers} users)</span></b></Link><Link href={`/chat-integrations/records/${item.provider}/failures`} className="rounded p-1 hover:bg-violet-50 focus-visible:outline"><span className="text-muted">Failures</span><b className="block text-violet-700 underline">{item.failureCount}</b></Link><div className="col-span-3 truncate text-muted">Last inbound: {fmt(item.lastInboundAt)}</div>{item.provider==='moya'&&<div className="col-span-3 space-y-1 border-t border-line pt-2 text-muted"><div>Inbound: {item.configured?'Ready':'Token needed'} · Replies: {item.outboundConfigured?'Ready':'API token needed'}{item.autoReplyEnabled?' · On':' · Off'}</div><div>Health checked: {fmt(item.lastStatusAt)} · Moya API {item.providerLatencyMs == null ? 'unreachable' : `${item.providerLatencyMs} ms`}</div><div>Unanswered AI messages: {item.unansweredCount ?? 0}</div>{item.replyFailureCount>0&&<div>Automatic reply failures recorded: {item.replyFailureCount}</div>}{item.statusDetail&&<div className="whitespace-normal">{item.statusDetail}</div>}</div>}</div></Card>;
      })}
    </div>

    <Card className="p-4"><div className="mb-3 flex items-center gap-2"><ShieldAlert className="h-5 w-5 text-violet-700"/><h2 className="font-extrabold">Test chat integration</h2></div><form onSubmit={submitTest} className="grid gap-3 sm:grid-cols-[10rem_1fr_auto] sm:items-end"><Field label="Partner"><select className="h-10 w-full rounded-lg border border-line bg-white px-3 text-sm" value={provider} onChange={e => setProvider(e.target.value)}>{['moya','whatsapp','rapidpro','infobip','turn','voiceflow','botpress','azure','lex'].map(x=><option key={x} value={x}>{x}</option>)}</select></Field><Field label="Test message"><Input value={testMessage} maxLength={500} onChange={e => setTestMessage(e.target.value)}/></Field><Button loading={busy}><Send className="mr-2 h-4 w-4"/>Record only</Button></form><p className="mt-2 text-xs text-muted">Record only creates a TEST conversation here. It does not contact a partner or customer.</p>{provider==='moya'&&<div className="mt-4 flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:items-end"><div className="sm:flex-1"><Field label="Your test mobile (with country code)"><Input value={testRecipient} inputMode="tel" placeholder="27…" maxLength={20} onChange={e=>setTestRecipient(e.target.value)}/></Field></div><div><Button type="button" variant="secondary" loading={busy} disabled={!moyaLiveReady||!testRecipient.trim()||!testMessage.trim()} onClick={()=>void sendMoyaTest()}><Send className="mr-2 h-4 w-4"/>Send live test</Button><p className="mt-1 text-xs text-muted">{moyaLiveReady ? 'Sends only to the test mobile above.' : 'Live test becomes available after Moya outbound credentials are configured.'}</p></div></div>}</Card>

    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(20rem,.9fr)]">
      <Card className="overflow-hidden p-0"><div className="flex flex-wrap items-center gap-2 border-b border-line p-3"><h2 className="mr-auto font-extrabold">Conversations <span className="ml-1 text-xs font-normal text-muted">· refreshes every 30 sec</span></h2><label className="flex h-9 items-center gap-2 rounded-lg border border-line px-2"><Search size={15}/><input aria-label="Search chat conversations" className="w-36 bg-transparent text-sm outline-none" placeholder="Search sender" value={search} onChange={e => setSearch(e.target.value)}/></label><select aria-label="Conversation type" className="h-9 rounded-lg border border-line bg-white px-2 text-xs font-semibold" value={source} onChange={e => setSource(e.target.value as typeof source)}><option value="ALL">All</option><option value="LIVE">Live</option><option value="TEST">Test</option></select></div>
        {conversations.loading && !conversations.data ? <Loading/> : !conversations.data?.length ? <p className="p-8 text-center text-sm text-muted">No conversations recorded yet.</p> : <div className="divide-y divide-line">{conversations.data.map(item=><div key={item.id} role="button" tabIndex={0} onClick={()=>setSelectedId(item.id)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setSelectedId(item.id)}}} className={`flex w-full items-center gap-3 px-3 py-3 text-left hover:bg-violet-50 ${selectedId===item.id?'bg-violet-50':''}`}><span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-violet-100 text-violet-700"><MessageCircle size={17}/></span><span className="min-w-0 flex-1"><span className="flex items-center gap-2"><b className="truncate text-sm">{item.externalContact}</b><span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase">{item.provider}</span>{item.source==='TEST'&&<span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">TEST</span>}{item.state==='NEEDS_HUMAN'&&<span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">Needs reply</span>}{item.state==='HUMAN_ACTIVE'&&<span className="rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-bold text-violet-900">Human</span>}</span><span className="block truncate text-xs text-muted">{item.lastMessage || 'No message preview'}</span></span><span className="shrink-0 text-right"><span className="block text-[10px] text-muted">{fmt(item.lastMessageAt)}</span><span className="text-[10px] text-muted">{item.messageCount} messages</span></span><details className="relative shrink-0" onClick={e=>e.stopPropagation()}><summary aria-label={`Actions for ${item.externalContact}`} className="grid h-9 w-9 cursor-pointer list-none place-items-center rounded-lg text-muted hover:bg-white hover:text-violet-800"><MoreHorizontal size={19}/></summary><div className="absolute right-0 z-20 mt-1 w-52 rounded-xl border border-line bg-white p-1 shadow-xl"><button type="button" className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-semibold hover:bg-violet-50" onClick={()=>{setSelectedId(item.id);setMessageWindow('24h')}}><Activity size={14}/>View last 24 hours</button><button type="button" className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-semibold hover:bg-violet-50" onClick={()=>{setSelectedId(item.id);setMessageWindow('all')}}><MessageCircle size={14}/>View full history</button>{item.provider==='moya'&&item.source==='LIVE'&&<button type="button" className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-semibold hover:bg-violet-50" onClick={()=>void setConversationMode(item.id,item.state==='HUMAN_ACTIVE'?'resume-ai':'takeover')}>{item.state==='HUMAN_ACTIVE'?<MessageCircle size={14}/>:<ShieldAlert size={14}/>} {item.state==='HUMAN_ACTIVE'?'Return to AI':'Take over chat'}</button>}<button type="button" className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-semibold hover:bg-violet-50" onClick={()=>void copySender(item.externalContact)}>{copiedSender===item.externalContact?<Check size={14}/>:<Copy size={14}/>} {copiedSender===item.externalContact?'Copied':'Copy sender'}</button></div></details><ChevronRight size={16}/></div>)}</div>}
      </Card>
      <Card className="flex min-h-64 flex-col overflow-hidden p-0">
        <div className="flex items-center gap-2 border-b border-line p-3">
          <div className="min-w-0 flex-1"><h2 className="truncate font-extrabold">{selected ? selected.externalContact : 'Conversation detail'}</h2><p className="text-xs text-muted">{selected ? `${selected.provider} · ${selected.source} · ${selected.state === 'NEEDS_HUMAN' ? 'Needs reply' : selected.state === 'HUMAN_ACTIVE' ? 'Human takeover' : 'AI active'}` : 'Select a sender to inspect messages.'}</p></div>
          {selected&&<select aria-label="Message time range" className="h-9 rounded-lg border border-line bg-white px-2 text-xs font-semibold" value={messageWindow} onChange={e=>setMessageWindow(e.target.value as '24h'|'all')}><option value="24h">Last 24 hours</option><option value="all">Full history</option></select>}
        </div>
        {!selected ? <div className="grid h-52 place-items-center text-sm text-muted">Choose a sender or use the three-dot menu</div> : <>
          {selected.draftService==='LOAN'&&<div className="border-b border-violet-100 bg-violet-50 p-3 text-sm"><div className="flex flex-wrap items-center gap-2"><b>Moya loan {selected.applicationId?'application':'draft'}</b><span className="rounded-full bg-white px-2 py-0.5 text-xs font-semibold">{selected.draftStep?.replaceAll('_',' ')}</span>{selected.applicationId&&<Link className="font-bold text-brand-purple underline" href={`/applications/${selected.applicationId}`}>Open back-office application</Link>}</div><p className="mt-1 text-xs text-muted">{selected.draftAmountCents==null?'Amount not captured':`R${(selected.draftAmountCents/100).toFixed(2)}`} · {selected.draftTermMonths??'Term not captured'} months · {selected.draftPurpose??'Purpose not captured'}{selected.draftEmail?` · ${selected.draftEmail}`:''}</p><p className="mt-1 text-xs">{selected.applicationId?'Submitted application is in the standard lender review pool.':'Saved draft only. The customer must sign in, link Moya and submit before lenders can review it.'}</p></div>}
          {messages.loading ? <Loading/> : <div className="max-h-[28rem] flex-1 space-y-2 overflow-y-auto p-3">{(messages.data??[]).map(msg=><div key={msg.id} className={`max-w-[90%] rounded-2xl px-3 py-2 text-sm ${msg.direction==='INBOUND'?'bg-slate-100 text-slate-900':'ml-auto bg-violet-100 text-violet-950'}`}><div className="mb-1 flex items-center gap-2 text-[10px] font-bold uppercase text-muted"><span>{msg.direction}</span>{msg.source==='TEST'&&<span className="text-amber-800">TEST</span>}<span className="ml-auto normal-case">{fmt(msg.occurredAt)}</span></div><p className="whitespace-pre-wrap break-words">{msg.content}</p></div>)}{!messages.data?.length&&<p className="py-10 text-center text-sm text-muted">No messages in this period.</p>}</div>}
          {selected.provider==='moya'&&selected.source==='LIVE'&&['HUMAN_ACTIVE','NEEDS_HUMAN'].includes(selected.state)&&<div className="border-t border-violet-100 bg-violet-50/70 p-3"><div className="flex items-center gap-2"><Sparkles size={17} className="text-violet-700"/><h3 className="flex-1 text-sm font-bold">AI staff copilot</h3><Button type="button" size="sm" variant="secondary" loading={insightsBusy} onClick={() => void refreshInsights()}>Refresh advice</Button></div><p className="mt-1 text-xs text-muted">Updates when new messages arrive. Check facts and edit the draft before sending.</p><div className="mt-2 whitespace-pre-wrap rounded-lg bg-white p-3 text-sm text-slate-800">{insightsBusy ? 'Reviewing the conversation…' : insights || 'Waiting for conversation context.'}</div>{/Draft reply:/i.test(insights)&&<Button type="button" size="sm" variant="secondary" className="mt-2" onClick={() => setReplyText(insights.split(/Draft reply:/i).at(-1)?.trim() || '')}>Use draft in reply box</Button>}</div>}
          {selected.provider==='moya'&&selected.source==='LIVE'&&<form onSubmit={sendHumanReply} className="flex items-center gap-2 border-t border-line p-3"><Input aria-label="Reply to Moya customer" maxLength={1000} placeholder={selected.state==='HUMAN_ACTIVE'?'Reply as XTRA-CASH support':'Reply and take over this chat'} value={replyText} onChange={e=>setReplyText(e.target.value)}/><Button loading={busy} disabled={!moyaLiveReady||!replyText.trim()}><Send size={15} className="mr-1"/>Send</Button></form>}
        </>}
      </Card>
    </div>
  </div>;
}
