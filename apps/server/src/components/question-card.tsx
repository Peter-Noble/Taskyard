import { useEffect, useRef, useState } from 'react';
import { COMMENT_IMAGE_TYPES, MAX_COMMENT_IMAGES, MAX_IMAGE_BYTES, type QuestionSet } from '@taskyard/protocol';
import { ChatMessage } from './chat-message';
import { DraftImage } from './comment-images';
import './question-card.css';

export type QuestionDrafts = Map<string, {
  current: number;
  later: boolean;
  rows: { choice: string; custom: string; other: boolean; skipped: boolean; files: File[] }[];
}>;

export function QuestionCard({ request, taskId, drafts, refresh }: {
  drafts: QuestionDrafts;
  request: QuestionSet;
  taskId: string;
  refresh: () => Promise<void>;
}) {
  const { questions, actor: agent, title, request_id: id, answers: result } = request;
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [later, setLater] = useState(() => drafts.get(id)?.later ?? false);
  const [current, setCurrent] = useState(() => drafts.get(id)?.current ?? 0);
  const customInput = useRef<HTMLTextAreaElement>(null);
  const [rows, setRows] = useState(() => drafts.get(id)?.rows ?? questions.map(() => ({ choice: '', custom: '', other: false, skipped: false, files: [] as File[] })));
  useEffect(() => {
    if (result) drafts.delete(id);
    else drafts.set(id, { current, later, rows });
  }, [drafts, id, current, later, rows, result]);

  const [error, setError] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  const nav = useRef<HTMLDivElement>(null);
  const answers = rows.map(row => ({ text: row.skipped ? '' : row.other ? row.custom.trim() : row.choice, files: row.skipped ? [] : row.files, skipped: row.skipped }));
  const count = answers.filter(a => a.text || a.skipped).length;
  const question = questions[current]!;
  const response = rows[current]!;

  async function submit() {
    if (busy) return;
    const total = answers.flatMap(a => a.files).reduce((sum, file) => sum + file.size, 0);
    if (total > MAX_COMMENT_IMAGES * MAX_IMAGE_BYTES) return setError('Attach up to 60 MiB across all answers.');
    const form = new FormData();
    const payload = answers.map(({ text, skipped, files }, i) => {
      for (const file of files) form.append('image' + i, file);
      return { question_id: questions[i]!.id, outcome: skipped ? 'skipped' : 'answered', text };
    });
    form.set('answers', JSON.stringify(payload));
    setError('');
    setBusy(true);
    try {
      const url = `/api/tasks/${encodeURIComponent(taskId)}/questions?request_id=${encodeURIComponent(id)}`;
      const res = await fetch(url, { method: 'POST', body: form });
      if (!res.ok && res.status !== 409) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error || 'Could not submit answers.');
      }
      setConflict(res.status === 409);
      drafts.delete(id);
      await refresh();
      requestAnimationFrame(() => document.getElementById('question-set-' + id)?.scrollIntoView({ block: 'nearest' }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit answers.');
    } finally {
      setBusy(false);
    }
  }

  function update(changes: Partial<typeof response>) {
    setRows(previous => previous.map((row, i) => i === current ? { ...row, ...changes } : row));
  }

  function attach(files: FileList) {
    const added = Array.from(files);
    if (response.files.length + added.length > MAX_COMMENT_IMAGES) {
      return setError('Attach up to six images per answer.');
    }
    if (added.some(file => !COMMENT_IMAGE_TYPES.includes(file.type) || file.size > MAX_IMAGE_BYTES)) {
      return setError('Choose JPEG, PNG or WebP images up to 10 MiB each.');
    }
    const total = [...answers.flatMap(a => a.files), ...added].reduce((sum, file) => sum + file.size, 0);
    if (total > MAX_COMMENT_IMAGES * MAX_IMAGE_BYTES) return setError('Attach up to 60 MiB across all answers.');
    setError('');
    update({ skipped: false, files: [...response.files, ...added] });
  }

  function move(index: number) {
    setCurrent(index);
    setError('');
    nav.current?.querySelectorAll('button')[index]?.focus();
  }

  const answered = result?.filter(answer => answer.outcome === 'answered').length ?? 0;
  return (
    <ChatMessage className="task-view-agent question-card" header={`${agent} · Questions #${id}`}>
      <div className="question-nav">
        <strong>{title}</strong>
        {result ? <span>{answered} answered · {result.length - answered} skipped</span> :
          <button type="button" className="btn btn-sm" aria-expanded={!later} onClick={() => setLater(!later)}>
            {later ? 'Resume questions' : 'Answer later'}
          </button>}
      </div>
      {conflict && <p role="alert">This request was already answered. Your submission was not saved.</p>}
      {result && <small>Submitted by {result[0]?.actor}</small>}
      {result && (
        <dl className="question-results">
          {questions.map((q, i) => {
            const answer = result[i]!;
            return (
              <div key={q.id}>
                <dt>{q.title}</dt>
                <dd>{answer.outcome === 'skipped' ? <em>Skipped</em> : answer.text}</dd>
              </div>
            );
          })}
        </dl>
      )}
      {later && !result && <p>Questions paused · {questions.length - count} remaining</p>}
      {!later && !result && (
        <form className="question-form" inert={busy} aria-busy={busy}
          onPaste={event => {
            if (event.clipboardData.files.length) {
              event.preventDefault();
              attach(event.clipboardData.files);
            }
          }}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing) return;
            if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
              event.preventDefault();
              if (count === questions.length) void submit();
              else move(answers.findIndex(answer => !answer.text && !answer.skipped));
            } else if (event.altKey && /^Digit[1-9]$/.test(event.code) && Number(event.code.slice(-1)) <= questions.length) {
              event.preventDefault();
              move(Number(event.code.slice(-1)) - 1);
            }
          }}
          onSubmit={event => {
            event.preventDefault();
            if (count === questions.length) void submit();
          }}>
          <div className="question-body" onKeyDown={event => {
            if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
            const target = event.target;
            if (!(target instanceof HTMLElement)) return;
            if (target === customInput.current) {
              if (event.key === 'Escape') {
                event.preventDefault();
                move(current);
              }
              return;
            }
            const radio = target instanceof HTMLInputElement && target.type === 'radio';
            if (!radio && !nav.current?.contains(target)) return;

            const last = questions.length - 1;
            const next = { ArrowLeft: Math.max(0, current - 1), ArrowRight: Math.min(last, current + 1),
              Home: 0, End: last }[event.key];
            if (next !== undefined) {
              event.preventDefault();
              move(next);
            } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
              event.preventDefault();
              const options = Array.from(event.currentTarget.querySelectorAll<HTMLInputElement>('input[type=radio]'));
              const index = options.findIndex(option => option === target);
              const delta = event.key === 'ArrowUp' ? -1 : 1;
              const start = delta === 1 ? 0 : options.length - 1;
              options[index < 0 ? start : Math.max(0, Math.min(options.length - 1, index + delta))]?.focus();
            } else if (radio && event.key === 'Enter') {
              event.preventDefault();
              if (!event.repeat) target.click();
            }
          }}>
            <div className="question-index" ref={nav} role="group" aria-label="Questions">
              {questions.map((q, i) => {
                const answer = answers[i]!;
                return (
                  <button key={q.id} type="button" tabIndex={current === i ? 0 : -1}
                    data-answered={Boolean(answer.text)} aria-current={i === current ? 'step' : undefined}
                    aria-label={`Question ${i + 1}, ${q.label}, ${answer.skipped ? 'skipped' : answer.text ? 'answered' : 'unanswered'}, ${answer.files.length} images`}
                    title={q.title} onClick={() => move(i)}>
                    <span>{answer.skipped ? '–' : answer.text ? '✓' : i + 1}</span>
                    <b>{q.label}</b>
                    {!!answer.files.length && <small>+{answer.files.length} img</small>}
                  </button>
                );
              })}
            </div>
            <fieldset key={current}>
              <legend>{current + 1}. {question.title}</legend>
              {question.options.map(choice => (
                <label key={choice}>
                  <input type="radio" name="answer" checked={!response.skipped && !response.other && response.choice === choice}
                    onChange={() => update({ choice, other: false, skipped: false })} />
                  {choice}
                </label>
              ))}
              <label>
                <input type="radio" name="answer" checked={response.skipped}
                  onChange={() => update({ skipped: true })} />
                Skip this question
              </label>
              <div className="custom-answer">
                <input type="radio" name="answer" aria-label="Write a custom answer" checked={!response.skipped && response.other}
                  onChange={() => { update({ skipped: false, other: true }); customInput.current?.focus(); }}
                  onClick={() => customInput.current?.focus()} />
                <textarea ref={customInput} className="chat-compose-input" rows={1} maxLength={10000}
                  aria-label="Custom answer" placeholder="Type your own answer…"
                  value={response.skipped ? '' : response.custom} onChange={event => update({ skipped: false, other: true, custom: event.target.value })} />
              </div>
              {response.skipped && <small>Only a skipped marker will be sent. No draft text or images.</small>}
              {!response.skipped && response.files.length > 0 && <div className="comment-tray">
                {response.files.map((file, i) => <DraftImage key={i} file={file} busy={false}
                  remove={() => { setError(''); update({ files: response.files.filter((_, j) => i !== j) }); }} />)}
              </div>}
            </fieldset>
          </div>
          {error && <p role="alert">{error}</p>}
          <input hidden type="file" multiple accept={COMMENT_IMAGE_TYPES.join(',')} ref={picker}
            onChange={event => { if (event.target.files) attach(event.target.files); event.target.value = ''; }} />
          <div className="question-nav">
            <button type="button" className="btn btn-ghost" onClick={() => picker.current?.click()}>+ Images</button>
            <button className="btn btn-primary" type="submit" disabled={busy || count !== questions.length}>{busy ? 'Sending…' : 'Submit'}</button>
          </div>
          <small className="form-help">← → Questions · ↑ ↓ Answers · Enter to pick<br />Ctrl/⌘ + Enter finds the first gap or submits when complete.</small>
        </form>
      )}
    </ChatMessage>
  );
}
