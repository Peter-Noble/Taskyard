import { useEffect, useRef, useState } from 'react';
import { COMMENT_IMAGE_TYPES, MAX_COMMENT_IMAGES, MAX_IMAGE_BYTES } from '@taskyard/protocol';
import { ChatMessage } from './chat-message';
import { DraftImage, PhotoSet } from './comment-images';
import './question-preview.css';

const questions = [
  { label: 'Audience', prompt: 'Who should see the new dashboard?', choices: ['Everyone', 'Admins only'] },
  { label: 'First view', prompt: 'Which view should open first?', choices: ['Tasks', 'Threads'] },
  { label: 'Rollout', prompt: 'How should we roll out the change?', choices: ['All at once', 'Start with a pilot'] },
];

export type PreviewAnswer = { text: string; files: File[] };

export function QuestionPreview({ submit }: { submit: (answers: PreviewAnswer[]) => void }) {
  const [current, setCurrent] = useState(0);
  const customInput = useRef<HTMLTextAreaElement>(null);
  const [rows, setRows] = useState(() => questions.map(() => ({ choice: '', custom: '', other: false, files: [] as File[] })));
  const [error, setError] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  const nav = useRef<HTMLDivElement>(null);
  const answers = rows.map(row => ({ text: row.other ? row.custom.trim() : row.choice, files: row.files }));
  const count = answers.filter(a => a.text).length;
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
    update({ files: [...response.files, ...added] });
  }

  function move(index: number) {
    setCurrent(index);
    setError('');
    nav.current?.querySelectorAll('button')[index]?.focus();
  }

  return (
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
          else move(answers.findIndex(answer => !answer.text));
        } else if (event.altKey && /^Digit[123]$/.test(event.code)) {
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
                aria-label={`Question ${i + 1}, ${q.label}, ${answer.text ? 'answered' : 'unanswered'}, ${answer.files.length} images`}
                title={q.prompt} onClick={() => move(i)}>
                <span>{answer.text ? '✓' : i + 1}</span>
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
              <input type="radio" name="answer" checked={!response.other && response.choice === choice}
                onChange={() => update({ choice, other: false })} />
              {choice}
            </label>
          ))}
          <div className="custom-answer">
            <input type="radio" name="answer" aria-label="Write a custom answer" checked={response.other}
              onChange={() => { update({ other: true }); customInput.current?.focus(); }}
              onClick={() => customInput.current?.focus()} />
            <textarea ref={customInput} className="chat-compose-input" id="live-task-comment" rows={1}
              aria-label="Custom answer" placeholder="Type your own answer…"
              value={response.custom} onChange={event => update({ other: true, custom: event.target.value })} />
          </div>
          {response.files.length > 0 && <div className="comment-tray">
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

export function AnswerPreview({ answers }: { answers: PreviewAnswer[] }) {
  return questions.map((q, i) => {
    const answer = answers[i]!;
    return (
      <ChatMessage key={q.prompt} className="task-view-mine" header="You · Preview comment"
        images={answer.files.length ? <AnswerImages files={answer.files} /> : null}>
        <strong>{q.prompt}</strong>
        <div style={{ whiteSpace: 'pre-wrap' }}>{answer.text}</div>
      </ChatMessage>
    );
  });
}
