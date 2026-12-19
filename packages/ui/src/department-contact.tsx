'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Mail } from 'lucide-react';
import { Button, Input } from './components';
import { useAuth, useToast } from './api';

type Department = { key: string; label: string; description: string };

export function DepartmentContactPanel({ title = 'Contact a team', compact = false }: { title?: string; compact?: boolean }) {
  const { client, me } = useAuth();
  const toast = useToast();
  const [departments, setDepartments] = useState<Department[]>([]);
  const [department, setDepartment] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [reference, setReference] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    client.request<{ items: Department[] }>('GET', '/contact/departments').then(result => {
      setDepartments(result.items);
      setDepartment(current => result.items.some(item => item.key === current) ? current : result.items[0]?.key ?? '');
    }).catch(e => setError(e instanceof Error ? e.message : 'Could not load contact options.'));
  }, [client]);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!department || !subject.trim() || message.trim().length < 10) return;
    setBusy(true); setError(''); setReference('');
    try {
      const result = await client.request<{ accepted: boolean; reference?: string; message?: string }>('POST', '/contact/message', {
        department, subject: subject.trim(), message: message.trim(), requestId: crypto.randomUUID(),
      });
      if (!result.accepted) throw new Error(result.message || 'Your message was not sent.');
      setReference(result.reference || ''); setSubject(''); setMessage('');
      toast(`Message sent · ${result.reference}`);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not send your message.'); }
    finally { setBusy(false); }
  }

  const selected = departments.find(item => item.key === department);
  return <section className={`rounded-2xl border border-[#e7d9ef] bg-white/90 ${compact ? 'p-3' : 'p-4'} text-[#1b1030]`}>
    <div className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-[#f1e3fb] text-[#7900bc]"><Mail className="h-5 w-5" /></span><div><h2 className="font-black">{title}</h2><p className="text-xs text-muted">Choose a department and we’ll send you a reference.</p></div></div>
    {reference && <div role="status" className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900"><b>Message sent</b><span className="ml-2">{reference}</span><p className="mt-1 text-xs">A copy was sent to {me?.email || 'your profile email'}. Reply to it to continue.</p></div>}
    {error && <p role="alert" className="mt-3 rounded-xl bg-rose-50 p-3 text-sm font-medium text-rose-800">{error}</p>}
    <form onSubmit={send} className="mt-3 space-y-3">
      <label className="block text-sm font-bold">Department<select required value={department} onChange={e => setDepartment(e.target.value)} className="mt-1.5 h-11 w-full rounded-xl border border-[#d9c9e5] bg-white px-3 text-sm font-medium">{departments.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}</select></label>
      {selected && <p className="-mt-1 text-xs text-muted">{selected.description}</p>}
      <label className="block text-sm font-bold">Subject<Input required maxLength={140} value={subject} onChange={e => setSubject(e.target.value)} placeholder="What do you need help with?" className="mt-1.5" /></label>
      <label className="block text-sm font-bold">Message<textarea required minLength={10} maxLength={4000} rows={compact ? 3 : 4} value={message} onChange={e => setMessage(e.target.value)} placeholder="Describe what happened or what you need." className="mt-1.5 w-full rounded-xl border border-[#d9c9e5] bg-white p-3 text-sm focus:border-[#8500c7] focus:outline-none focus:ring-2 focus:ring-[#8500c7]/20" /></label>
      <p className="text-xs text-muted">Do not include passwords, PINs, one-time codes or full card security details. Upload sensitive documents in the app.</p>
      <Button type="submit" className="w-full bg-gradient-to-r from-[#9500dc] to-[#6700b8] text-white shadow-[0_6px_16px_rgba(126,0,184,.25)]" loading={busy} disabled={!department || message.trim().length < 10}>Send to department</Button>
    </form>
  </section>;
}

