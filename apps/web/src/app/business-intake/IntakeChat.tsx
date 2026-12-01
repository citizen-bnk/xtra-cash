'use client';

import { useEffect, useState } from 'react';
import { PAYDAY_QUESTIONS, type PaydayAnswers, type PaydayQuestion } from '@xtra/shared';
import { Alert, Button, Card, Input, Textarea } from '@xtra/ui';

async function request(action: 'open' | 'submit', data: object, signal?: AbortSignal) {
  const response = await fetch('/api/payday/intake/' + action, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    cache: 'no-store', body: JSON.stringify(data), signal,
  });
  const result = await response.json();
  if (!response.ok) throw new Error(typeof result.message === 'string' ? result.message : 'This request could not be completed.');
  return result as { questions: PaydayQuestion[]; submitted: boolean };
}

export default function IntakeChat() {
  const [token, setToken] = useState('');
  const [ready, setReady] = useState(false);
  const [questions, setQuestions] = useState<PaydayQuestion[]>([]);
  const [answers, setAnswers] = useState<PaydayAnswers>({});
  const [current, setCurrent] = useState(0);
  const [consent, setConsent] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const key = new URLSearchParams(location.hash.slice(1)).get('invite') ?? '';
    if (!/^[\w-]{43}$/.test(key)) {
      setError('Open the complete private link from your XTRA-CASH contact.');
      return;
    }
    const controller = new AbortController();
    setToken(key);
    request('open', { token: key }, controller.signal).then(result => {
      setSubmitted(result.submitted);
      setQuestions(result.questions);
      setReady(true);
    }).catch(cause => {
      if (!controller.signal.aborted) setError(cause.message);
    });
    return () => controller.abort();
  }, []);

  const question = questions[current];
  const answer = question ? answers[question] ?? '' : '';
  async function submit() {
    if (busy || !consent) return;
    setBusy(true);
    setError('');
    try {
      await request('submit', { token, consent, answers: Object.fromEntries(Object.entries(answers).filter(([, value]) => value.trim())) });
      setSubmitted(true);
      setAnswers({});
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Answers could not be submitted. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return <main className="min-h-screen bg-[#f8f3fb] px-4 py-8">
    <div className="mx-auto max-w-xl">
      <header className="rounded-3xl bg-gradient-to-br from-[#271541] to-[#5c2394] px-6 py-7 text-white">
        <img src="/brand/lockup-white.png" alt="XTRA-CASH" className="mb-5 w-36" />
        <h1 className="text-2xl font-bold">Business conversation</h1>
        <p className="mt-2 text-sm text-white/85">Answer the questions your XTRA-CASH contact sent you. You can skip anything you need to confirm later.</p>
      </header>
      <Card className="mt-4 space-y-4">
        {error && <Alert tone="red">{error}</Alert>}
        {submitted ? <p role="status" className="font-semibold">Thank you. Your answers are with your XTRA-CASH contact.</p> :
          !ready ? !error && <p role="status">Opening your conversation…</p> : question ?
            <form key={question} className="space-y-4" onSubmit={event => { event.preventDefault(); setError(''); setCurrent(current + 1); }}>
              <p className="text-xs font-semibold text-muted">Question {current + 1} of {questions.length}</p>
              {current > 0 && answers[questions[current - 1]!] &&
                <p className="ml-auto max-w-[85%] break-words rounded-2xl bg-[#f1e5fc] p-3 text-sm">{answers[questions[current - 1]!]}</p>}
              <label htmlFor="answer" className="block rounded-2xl bg-slate-100 p-4 font-semibold">{PAYDAY_QUESTIONS[question].prompt}</label>
              {question === 'payrollSetup' || question === 'decisionProcess' ?
                <Textarea id="answer" maxLength={PAYDAY_QUESTIONS[question].limit} value={answer} onChange={event => setAnswers({ ...answers, [question]: event.target.value })} /> :
                <Input id="answer" type={question === 'followUpAt' ? 'date' : 'text'} inputMode={question === 'headcount' ? 'numeric' : undefined}
                  maxLength={PAYDAY_QUESTIONS[question].limit} value={answer} onChange={event => setAnswers({ ...answers, [question]: event.target.value })} />}
              <div className="flex flex-wrap gap-2">
                <Button type="submit">{answer.trim() ? 'Next' : 'Skip for now'}</Button>
                {current > 0 && <Button type="button" variant="secondary" onClick={() => setCurrent(current - 1)}>Back</Button>}
              </div>
            </form> : <div className="space-y-4">
              <h2 className="font-bold">Review your answers</h2>
              <dl className="space-y-2 text-sm">{questions.map((key,index) => <div key={key} className="flex items-start justify-between gap-4 rounded-xl bg-slate-50 p-3">
                <div className="min-w-0"><dt className="font-semibold">{PAYDAY_QUESTIONS[key].label}</dt><dd className="break-words">{answers[key]?.trim() || 'Skipped'}</dd></div>
                <button type="button" className="text-brand-purple underline" onClick={() => setCurrent(index)}>Edit</button>
              </div>)}</dl>
              <label className="flex items-start gap-3 text-sm">
                <input className="mt-1" type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} />
                I am authorised to share these business details and agree that XTRA-CASH may use these answers to follow up about this discussion.
              </label>
              <Button type="button" loading={busy} disabled={!consent || !Object.values(answers).some(value => value?.trim())} onClick={() => void submit()}>Send answers</Button>
            </div>}
        {!submitted && <p className="text-xs text-muted">Do not share employee names, identity numbers, banking details or payroll records.</p>}
      </Card>
    </div>
  </main>;
}
