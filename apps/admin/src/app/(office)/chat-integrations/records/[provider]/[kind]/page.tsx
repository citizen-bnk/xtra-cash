'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, UserRound } from 'lucide-react';
import { Card, Loading, PageHeader, useApi } from '@xtra/ui';

type RecordRow = { id?: string; conversationId?: string; sender: string; state?: string; direction?: string; content?: string; deliveryStatus?: string; status?: string; occurredAt?: string; lastMessageAt?: string; linked?: boolean; userId?: string | null; profileName?: string | null; profileEmail?: string | null; profileMobile?: string | null; claimedEmail?: string | null; claimedMobile?: string | null; messageCount?: number };
const kinds = ['messages', 'senders', 'failures'] as const;
const providers = ['moya', 'whatsapp', 'rapidpro', 'infobip', 'turn', 'voiceflow', 'botpress', 'azure', 'lex'];
const dateLabel = (value?: string) => value ? new Date(value).toLocaleString('en-ZA', { dateStyle: 'medium', timeStyle: 'short' }) : '—';

export default function ChatRecordsPage() {
  const params = useParams<{ provider: string; kind: string }>();
  const provider = params.provider;
  const kind = params.kind;
  const [page, setPage] = useState(0);
  const valid = providers.includes(provider) && kinds.includes(kind as typeof kinds[number]);
  const records = useApi(c => valid ? c.request<RecordRow[]>('GET', `/admin/chat-integrations/records/${kind}?provider=${encodeURIComponent(provider)}&page=${page}`) : Promise.resolve([]), [provider, kind, page]);
  if (!valid) return <Card className="p-6">Choose a valid chat record view.</Card>;
  return <div className="space-y-4">
    <Link href="/chat-integrations" className="inline-flex items-center gap-2 text-sm font-semibold text-violet-700"><ArrowLeft size={16}/>Chat integrations</Link>
    <PageHeader title={`${provider.toUpperCase()} ${kind}`} subtitle={kind === 'senders' ? 'Sender identities and verified XTRA-CASH profile links.' : kind === 'messages' ? 'Live messages from the last 24 hours.' : 'Provider delivery failure events.'}/>
    <nav className="flex flex-wrap gap-2" aria-label="Chat records">{kinds.map(option=><Link key={option} href={`/chat-integrations/records/${provider}/${option}`} className={`rounded-lg px-3 py-2 text-sm font-semibold capitalize ${kind===option?'bg-violet-700 text-white':'bg-violet-50 text-violet-800'}`}>{option}</Link>)}</nav>
    <Card className="overflow-hidden p-0">{records.loading&&!records.data?<Loading/>:!records.data?.length?<p className="p-8 text-center text-sm text-muted">No {kind} in this view.</p>:<div className="divide-y divide-line">{records.data.map((row,index)=><div key={row.id||row.conversationId||index} className="flex items-start gap-3 p-4"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-violet-100 text-violet-700"><UserRound size={17}/></span><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><b className="break-all text-sm">{row.sender||'Unknown sender'}</b>{kind==='senders'&&<span className={`rounded-full px-2 py-0.5 text-xs font-bold ${row.linked?'bg-emerald-100 text-emerald-800':'bg-slate-100 text-slate-700'}`}>{row.linked?'Linked user':'Unlinked sender'}</span>}{row.status&&<span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-bold text-red-800">{row.status.replaceAll('_',' ')}</span>}</div>{kind==='senders'?<div className="mt-1 text-sm text-muted">{row.linked?<><span>{row.profileName||'XTRA-CASH user'}</span><span className="mx-1">·</span><span>{row.profileEmail||'No email'}</span><span className="mx-1">·</span><span>{row.profileMobile||'No mobile'}</span></>:<span>No verified XTRA-CASH profile link. Sender details are not treated as account identity.</span>}<div>{row.claimedEmail||row.claimedMobile ? `Stated by sender (unverified): ${row.claimedEmail||'no email'} · ${row.claimedMobile||'no mobile'}` : 'No contact details stated'}</div><div>{row.messageCount||0} messages · {row.state||'OPEN'}</div></div>:<p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-700">{row.content||'No message body recorded'}</p>}<p className="mt-2 text-xs text-muted">{kind==='senders'?dateLabel(row.lastMessageAt):dateLabel(row.occurredAt)}{row.direction?` · ${row.direction}`:''}{row.deliveryStatus?` · ${row.deliveryStatus}`:''}</p></div>{row.conversationId&&<Link href={`/chat-integrations?conversation=${encodeURIComponent(row.conversationId)}&sender=${encodeURIComponent(row.sender||'')}`} className="shrink-0 text-xs font-semibold text-violet-700 underline">Open chat</Link>}</div>)}</div>}</Card>
    <div className="flex items-center justify-between text-sm"><button type="button" disabled={page===0} onClick={()=>setPage(value=>value-1)} className="inline-flex items-center gap-1 font-semibold disabled:opacity-40"><ChevronLeft size={16}/>Previous</button><span>Page {page+1}</span><button type="button" disabled={(records.data?.length||0)<50} onClick={()=>setPage(value=>value+1)} className="inline-flex items-center gap-1 font-semibold disabled:opacity-40">Next<ChevronRight size={16}/></button></div>
  </div>;
}
