import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { COMMENT_IMAGE_TYPES, MAX_COMMENT_IMAGES, MAX_IMAGE_BYTES } from '@taskyard/protocol';
import { ChatCommentComposer, ChatMessage } from './chat-message';
import { DraftImage, PhotoSet } from './comment-images';
import './question-preview.css';

const dashboard = [
  { label: 'Audience', prompt: 'Who should see the new dashboard?', choices: ['Everyone', 'Admins only'] },
  { label: 'First view', prompt: 'Which view should open first?', choices: ['Tasks', 'Threads'] },
  { label: 'Rollout', prompt: 'How should we roll out the change?', choices: ['All at once', 'Start with a pilot'] },
];

const release = [
  { label: 'Timing', prompt: 'When should we announce the dashboard?', choices: ['Before rollout', 'After rollout'] },
  { label: 'Channel', prompt: 'Where should we announce it?', choices: ['Email', 'In the app'] },
];

type Answer = { text: string; files: File[]; skipped: boolean };
type Request = { id: number; agent: string; title: string; questions: typeof dashboard };
type Entry = { request: Request } | { replyTo: Request; answers: Answer[] } | { comment: string };

function QuestionCard({ request, result, submit }: {
  request: Request;
  result?: Answer[];
  submit: (answers: Answer[]) => void;
}) {
  const { questions, agent, title, id } = request;
  const [later, setLater] = useState(false);
  const [current, setCurrent] = useState(0);
  const customInput = useRef<HTMLTextAreaElement>(null);
  const [rows, setRows] = useState(() => questions.map(() => ({ choice: '', custom: '', other: false, skipped: false, files: [] as File[] })));
  const [error, setError] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  const nav = useRef<HTMLDivElement>(null);
  const answers = rows.map(row => ({ text: row.skipped ? '' : row.other ? row.custom.trim() : row.choice, files: row.skipped ? [] : row.files, skipped: row.skipped }));
  const count = answers.filter(a => a.text || a.skipped).length;
  const question = questions[current]!;
  const response = rows[current]!;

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
    setError('');
    update({ skipped: false, files: [...response.files, ...added] });
  }

  function move(index: number) {
    setCurrent(index);
    setError('');
    nav.current?.querySelectorAll('button')[index]?.focus();
  }

  const answered = result?.filter(answer => !answer.skipped).length ?? 0;
  return (
    <ChatMessage className="task-view-agent question-card" header={`${agent} · Questions #${id}`}>
      <div className="question-nav">
        <strong>{title}</strong>
        {result ? <span>{answered} answered · {result.length - answered} skipped</span> :
          <button type="button" className="btn btn-sm" aria-expanded={!later} onClick={() => setLater(!later)}>
            {later ? 'Resume questions' : 'Answer later'}
          </button>}
      </div>
      {result && (
        <dl className="question-results">
          {questions.map((q, i) => {
            const answer = result[i]!;
            return (
              <div key={q.label}>
                <dt>{q.prompt}</dt>
                <dd>{answer.skipped ? <em>Skipped</em> : answer.text}</dd>
              </div>
            );
          })}
        </dl>
      )}
      {later && <p>Saved in this preview · {questions.length - count} remaining</p>}
      {!later && !result && (
        <form className="question-preview"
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
              if (count === questions.length) submit(answers);
              else move(answers.findIndex(answer => !answer.text && !answer.skipped));
            } else if (event.altKey && /^Digit[123]$/.test(event.code) && Number(event.code.slice(-1)) <= questions.length) {
              event.preventDefault();
              move(Number(event.code.slice(-1)) - 1);
            }
          }}
          onSubmit={event => {
            event.preventDefault();
            if (count === questions.length) submit(answers);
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
                  <button key={q.label} type="button" tabIndex={current === i ? 0 : -1}
                    data-answered={Boolean(answer.text)} aria-current={i === current ? 'step' : undefined}
                    aria-label={`Question ${i + 1}, ${q.label}, ${answer.skipped ? 'skipped' : answer.text ? 'answered' : 'unanswered'}, ${answer.files.length} images`}
                    title={q.prompt} onClick={() => move(i)}>
                    <span>{answer.skipped ? '–' : answer.text ? '✓' : i + 1}</span>
                    <b>{q.label}</b>
                    {!!answer.files.length && <small>+{answer.files.length} img</small>}
                  </button>
                );
              })}
            </div>
            <fieldset key={current}>
              <legend>{current + 1}. {question.prompt}</legend>
              {question.choices.map(choice => (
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
                <textarea ref={customInput} className="chat-compose-input" rows={1}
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
            <button className="btn btn-primary" type="submit" disabled={count !== questions.length}>Submit</button>
          </div>
          <small className="form-help">← → Questions · ↑ ↓ Answers · Enter to pick<br />Preview only · Ctrl/⌘ + Enter finds the first gap or submits when complete.</small>
        </form>
      )}
    </ChatMessage>
  );
}

function AnswerImages({ files }: { files: File[] }) {
  const [photos, setPhotos] = useState<{ src: string; name: string }[]>([]);
  useEffect(() => {
    const next = files.map(file => ({ src: URL.createObjectURL(file), name: file.name }));
    setPhotos(next);
    return () => next.forEach(photo => URL.revokeObjectURL(photo.src));
  }, [files]);
  return <PhotoSet photos={photos} />;
}

export function useQuestionPreview() {
  const [entries, setEntries] = useState<Entry[]>([
    { request: { id: 1, agent: 'Codex', title: 'Dashboard defaults', questions: dashboard } },
  ]);
  const [comment, setComment] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const requests = entries.filter(entry => 'request' in entry);
  const pending = requests.filter(({ request }) =>
    !entries.some(entry => 'replyTo' in entry && entry.replyTo.id === request.id));

  useLayoutEffect(() => {
    const latest = entries.at(-1);
    if (latest && 'replyTo' in latest) {
      document.getElementById('question-set-' + latest.replyTo.id)?.scrollIntoView({ block: 'nearest' });
    } else if (entries.length > 1) {
      end.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [entries]);

  function add(agent: string) {
    const id = requests.length + 1;
    const request = { id, agent, title: 'Release announcement', questions: release };
    setEntries(previous => [...previous, { request }]);
  }

  const history = (
    <>
      {entries.map((entry, index) => {
        if ('comment' in entry) {
          return <ChatMessage key={index} className="task-view-mine" header="You · Preview comment">
            {entry.comment}
          </ChatMessage>;
        }
        if ('request' in entry) {
          const reply = entries.find(e => 'replyTo' in e && e.replyTo.id === entry.request.id);
          return <div key={index} id={'question-set-' + entry.request.id} className="question-anchor">
            <QuestionCard request={entry.request} result={reply && 'replyTo' in reply ? reply.answers : undefined}
              submit={answers => setEntries(previous => [...previous, { replyTo: entry.request, answers }])} />
          </div>;
        }
        return entry.answers.map((answer, i) => (
          <ChatMessage key={index + '-' + i} className="task-view-mine"
            header={`You · Reply to ${entry.replyTo.agent} #${entry.replyTo.id}`}
            images={answer.files.length ? <AnswerImages files={answer.files} /> : null}>
            <strong>{entry.replyTo.questions[i]?.prompt}</strong>
            <div style={{ whiteSpace: 'pre-wrap' }}>{answer.skipped ? 'Skipped' : answer.text}</div>
          </ChatMessage>
        ));
      })}
      <div ref={end} style={{ marginTop: 'calc(-1 * var(--space-5))' }} />
    </>
  );

  const footer = (
    <footer className="task-compose-footer preview-footer">
      <div className="preview-tools">
        <strong>Preview only</strong>
        <button className="btn btn-sm" onClick={() => add('Codex')}>+ Codex questions</button>
        <button className="btn btn-sm" onClick={() => add('Claude')}>+ Claude questions</button>
      </div>
      {pending.length > 0 && <div className="preview-tools">
        Open questions
        {pending.map(({ request }) => (
          <button key={request.id} className="btn btn-sm" onClick={() => {
            const card = document.getElementById('question-set-' + request.id);
            card?.scrollIntoView({ block: 'nearest' });
            card?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
          }}>{request.agent} #{request.id}</button>
        ))}
      </div>}
      <ChatCommentComposer id="live-task-comment" value={comment} onChange={setComment} onSubmit={event => {
        event.preventDefault();
        if (!comment.trim()) return;
        setEntries(previous => [...previous, { comment }]);
        setComment('');
      }} />
    </footer>
  );
  return { history, footer };
}
