'use client';
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@xtra/ui';
import { PAYDAY_QUESTIONS } from '@xtra/shared';

export type LeadDraft = { legalName: string; registrationNumber: string; contactName: string; contactChannel: string; address: string; headcount: string; permissionReference: string; nextAction: string; followUpAt: string };
type Suggestion = { field: keyof LeadDraft; value: string; sourceQuote: string };
type Reply = { message: string; values: Suggestion[]; meetingNotes: string[]; contractFacts: string[]; followUpDraft?: string };
type Meeting = { id: string; sha256: string; transcript: string | null; transcriptionStatus: string; message: string };

const guide = ['legalName','registrationNumber','contactName','contactChannel','address','headcount','nextAction','followUpAt'] as const;
const label = (key: keyof LeadDraft) => key in PAYDAY_QUESTIONS ? PAYDAY_QUESTIONS[key as keyof typeof PAYDAY_QUESTIONS].label :
  key === 'nextAction' ? 'Next action' : 'Contact permission evidence';

export default function LeadAssistant({ values, notes, onApply, onMeeting, onNotes, onBusy }: { values: LeadDraft; notes: string; onApply: (values: Partial<LeadDraft>) => void; onMeeting: (id: string) => void; onNotes: (notes: string) => void; onBusy: (busy: boolean) => void }) {
  const { client } = useAuth();
  const [chat, setChat] = useState<{ role: 'employee' | 'assistant'; text: string }[]>([]);
  const [message, setMessage] = useState('');
  const [reply, setReply] = useState<Reply | null>(null);
  const [transcript, setTranscript] = useState('');
  const [meetingId, setMeetingId] = useState('');
  const [consent, setConsent] = useState(false);
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const alive = useRef(false);
  const [starting, setStarting] = useState(false);
  const [status, setStatus] = useState('');
  const [emailDraft, setEmailDraft] = useState('');
  const nextQuestion = guide.find(key => !values[key]);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (recorder.current?.state === 'recording') {
        recorder.current.onstop = null;
        recorder.current.stop();
      }
      streamRef.current?.getTracks().forEach(track => track.stop());
    };
  }, []);
  useEffect(() => {
    onBusy(busy || starting || recording);
    return () => onBusy(false);
  }, [busy, starting, recording, onBusy]);

  async function ask(text = message, source = transcript) {
    if (!text.trim() || busy) return;
    setBusy(true); setError('');
    try {
      const answer = await client.request<Reply>('POST', '/payday/lead-assistant', { message: text, history: chat.slice(-12), transcript: source || undefined, known: guide.filter(key => values[key]) });
      setChat(current => [...current, { role: 'employee' as const, text }, { role: 'assistant' as const, text: answer.message }].slice(-12));
      setReply(answer); setMessage('');
      if (answer.followUpDraft) setEmailDraft(answer.followUpDraft);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The assistant is unavailable. Enter the lead manually.'); }
    finally { setBusy(false); }
  }

  async function importMeeting(form: HTMLFormElement) {
    if (busy || !consent || meetingId) return;
    const inputs = new FormData(form);
    const data = { provider:inputs.get('provider'), transcriptId:inputs.get('transcriptId'), apiKey:inputs.get('apiKey'), consent:true };
    form.reset();
    setBusy(true);
    setError('');
    try {
      const imported = await client.request<{ id: string; transcript: string; truncated: boolean }>('POST','/payday/lead-assistant/import',data);
      setMeetingId(imported.id);
      onMeeting(imported.id);
      setTranscript(imported.transcript);
      setStatus(imported.truncated
        ? 'Imported the first 20,000 characters. Review remaining decisions in the provider and add relevant excerpts below.'
        : 'Transcript imported. Prepare the meeting brief and follow-up below.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not import this meeting.'); }
    finally { setBusy(false); }
  }

  function downloadBrief() {
    const fields = Object.entries(values).filter(([,value]) => value.trim())
      .map(([key,value]) => label(key as keyof LeadDraft) + ': ' + value);
    const body = ['XTRA-CASH | EMPLOYER DISCOVERY BRIEF', 'Draft for internal review', '', ...fields, '', notes].join('\n');
    const link = document.createElement('a');
    const url = URL.createObjectURL(new Blob([body], { type:'text/plain' }));
    link.href = url;
    link.download = 'xtra-cash-employer-discovery.txt';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url),1000);
  }

  async function startRecording() {
    if (!consent) { setError('Confirm that everyone in the meeting agreed to recording.'); return; }
    setError('');
    setStarting(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!alive.current) { stream.getTracks().forEach(track => track.stop()); return; }
      streamRef.current = stream;
      const options = ['audio/webm;codecs=opus','audio/mp4','audio/webm'].find(type => MediaRecorder.isTypeSupported(type));
      const next = new MediaRecorder(stream, { ...(options ? { mimeType: options } : {}), audioBitsPerSecond: 24000 });
      chunks.current = [];
      next.ondataavailable = event => { if (event.data.size) chunks.current.push(event.data); };
      next.onstop = () => { stream.getTracks().forEach(track => track.stop()); void saveRecording(next.mimeType); };
      next.start(); recorder.current = next; setRecording(true);
    } catch {
      streamRef.current?.getTracks().forEach(track => track.stop());
      setError('Microphone access is unavailable. You can type meeting notes instead.');
    } finally { setStarting(false); }
  }

  async function saveRecording(mimeType: string) {
    setBusy(true);
    setError('');
    setStatus('');
    try {
      const blob = new Blob(chunks.current, { type: mimeType });
      if (blob.size > 4 * 1024 * 1024) throw new Error('This recording exceeds 4 MB. Record a shorter segment or type meeting notes.');
      const form = new FormData();
      form.append('file', blob, mimeType.includes('mp4') ? 'meeting.mp4' : 'meeting.webm');
      form.append('consentDeclaration', 'I confirmed all participants consented to recording this meeting.');
      const result = await client.request<Meeting>('POST', '/payday/lead-assistant/record', form);
      setMeetingId(result.id); onMeeting(result.id);
      if (result.transcript) { setTranscript(result.transcript); setStatus('Recording transcribed. Prepare notes below or enter your own.'); }
      else setStatus(result.message);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Recording could not be saved.'); }
    finally { setBusy(false); }
  }

  const secondary = 'rounded-xl border border-purple-700 px-4 py-2 text-sm font-semibold text-purple-700 disabled:opacity-50';
  return <section className="space-y-4 rounded-3xl border border-purple-200 bg-[#fbf7ff] p-5">
    <div><h3 className="text-lg font-bold">Lead assistant</h3><p className="text-sm text-slate-600">Talk through the lead, import a transcript or paste a business email. Review the proposed details before saving.</p></div>
    {nextQuestion && <p className="rounded-2xl bg-white p-3 text-sm font-semibold">
      {nextQuestion === 'nextAction' ? 'What did you agree to do next?' : PAYDAY_QUESTIONS[nextQuestion].prompt}
    </p>}
    <div className="max-h-52 space-y-2 overflow-auto" aria-live="polite">
      {chat.map((entry, index) => <p key={index} className={`rounded-xl p-3 text-sm ${entry.role === 'employee' ? 'bg-purple-100' : 'bg-white'}`}>{entry.text}</p>)}
    </div>
    <form className="space-y-2" onSubmit={event => { event.preventDefault(); void ask(); }}>
      <textarea aria-label="Message the lead assistant" className="w-full rounded-xl border p-3" value={message} maxLength={4000}
        onChange={event => setMessage(event.target.value)} placeholder="Tell the assistant what the business said" rows={3} />
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy || !message.trim()} className="rounded-xl bg-purple-700 p-3 text-sm font-semibold text-white disabled:opacity-50">Ask assistant</button>
        {nextQuestion && <button type="button" className={secondary} disabled={busy || !message.trim()} onClick={() => {
          const value = message.trim();
          const question = nextQuestion === 'nextAction' ? { limit:200 } : PAYDAY_QUESTIONS[nextQuestion];
          if (value.length > question.limit || (nextQuestion === 'headcount' && !/^[1-9]\d{0,6}$/.test(value)) ||
              (nextQuestion === 'followUpAt' && !/^\d{4}-\d{2}-\d{2}$/.test(value))) {
            setError('Enter a direct answer in the requested format. Use YYYY-MM-DD for dates.');
            return;
          }
          onApply({ [nextQuestion]:value });
          setMessage('');
          setError('');
        }}>Use as answer to this question</button>}
      </div>
    </form>
    <details className="space-y-3 border-t pt-3">
      <summary className="cursor-pointer font-bold">Recording, transcript or email evidence</summary>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} />
        <span>I confirmed that all participants agreed to recording and that I may use this transcript for lead intake.</span></label>
      <button type="button" disabled={busy || starting || !!meetingId || (!recording && !consent)} className={secondary}
        onClick={() => recording ? (setBusy(true), recorder.current?.stop(), setRecording(false)) : void startRecording()}>
        {recording ? 'Stop and save recording' : 'Record meeting here'}
      </button>
      {!meetingId && <form className="grid gap-2 sm:grid-cols-2" onSubmit={event => { event.preventDefault(); void importMeeting(event.currentTarget); }}>
        <label className="block text-sm">Meeting provider<select name="provider" className="block w-full rounded-xl border bg-white p-2"><option value="fireflies">Fireflies.ai</option><option value="otter">Otter.ai</option></select></label>
        <label className="block text-sm">Transcript or conversation ID<input name="transcriptId" required pattern="[a-zA-Z0-9_-]{5,160}" className="block w-full rounded-xl border p-2" /></label>
        <label className="block text-sm">Your provider API key<input name="apiKey" required type="password" autoComplete="off" maxLength={512} className="block w-full rounded-xl border p-2" /></label>
        <button type="submit" disabled={!consent || busy || recording || starting} className={secondary + ' self-end'}>Import meeting transcript</button>
        <p className="text-xs text-slate-600 sm:col-span-2">Use a key authorised for this recording. XTRA-CASH uses it for this import and does not store it.</p>
      </form>}
      {meetingId && <p className="text-xs text-slate-600">Meeting evidence attached to this draft.</p>}
      <label className="block text-sm">Meeting transcript, notes or relevant business email
        <textarea className="mt-1 w-full rounded-xl border p-3" rows={4} maxLength={20000} value={transcript} onChange={event => setTranscript(event.target.value)}
          placeholder="Paste only the relevant business details" />
      </label>
      <button type="button" disabled={busy || !transcript.trim()} className={secondary}
        onClick={() => void ask('Prepare lead details, meeting minutes and a follow-up email from these notes.')}>Prepare from evidence</button>
    </details>
    {reply && <div className="space-y-3 border-t pt-4">
      {reply.values.map(item => <div key={item.field + item.sourceQuote} className="rounded-xl bg-white p-3 text-sm">
        <p><strong>{label(item.field)}</strong> · {item.value}</p><small className="block text-slate-500">“{item.sourceQuote}”</small>
        <button type="button" className="mt-1 text-brand-purple underline" disabled={values[item.field] === item.value}
          onClick={() => onApply({[item.field]:item.value})}>{values[item.field] === item.value ? 'Accepted' : 'Accept answer'}</button>
      </div>)}
      {!!(reply.meetingNotes.length || reply.contractFacts.length) && <div className="space-y-2">
        {[...reply.meetingNotes,...reply.contractFacts].map((note,index) => <p key={index} className="text-sm">{note}</p>)}
        <button type="button" className={secondary} onClick={() => onNotes([...reply.meetingNotes,
          ...(reply.contractFacts.length ? ['', 'Facts for contract preparation', ...reply.contractFacts] : [])].join('\n').slice(0,6000))}>Use reviewed notes</button>
      </div>}
    </div>}
    <label className="block text-sm font-medium">Notes to save with the lead
      <textarea className="mt-1 w-full rounded-xl border p-3 font-normal" rows={3} maxLength={6000} value={notes} onChange={event => onNotes(event.target.value)} />
    </label>
    <button type="button" disabled={!notes && !Object.values(values).some(Boolean)} onClick={downloadBrief} className={secondary}>Download discovery brief</button>
    {!emailDraft && (values.legalName || values.nextAction) && <button type="button" className={secondary} onClick={() => {
      setEmailDraft([`Hello${values.contactName ? ' ' + values.contactName : ''},`, '', 'Thank you for speaking with XTRA-CASH.',
        values.nextAction ? `I’m following up on: ${values.nextAction}.` : 'Please let me know a convenient time to continue the discussion.',
        '', 'XTRA-CASH Business Development'].join('\n'));
    }}>Prepare follow-up email</button>}
    {emailDraft && <div className="space-y-2">
      <label className="block text-sm font-medium">Follow-up email draft<textarea className="mt-1 w-full rounded-xl border p-3 font-normal" rows={6} maxLength={1800}
        value={emailDraft} onChange={event => setEmailDraft(event.target.value)} /></label>
      <a className="text-sm font-semibold text-brand-purple underline"
        href={`mailto:${values.contactChannel.includes('@') ? encodeURIComponent(values.contactChannel) : ''}?subject=XTRA-CASH%20meeting%20follow-up&body=${encodeURIComponent(emailDraft)}`}>Open reviewed email draft</a>
    </div>}
    {status && <p role="status" className="text-sm text-slate-600">{status}</p>}
    {error && <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm">{error}</p>}
  </section>;
}
