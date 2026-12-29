import { useEffect, useRef, useState } from 'react';
import { COMMENT_IMAGE_TYPES, MAX_COMMENT_IMAGES, MAX_IMAGE_BYTES } from '@taskyard/protocol';
import { ChatMessage } from './chat-message';
import { DraftImage } from './comment-images';
import './question-preview.css';

const questions = [
  { label: 'Audience', prompt: 'Who should see the new dashboard?', choices: ['Everyone', 'Admins only'] },
  { label: 'First view', prompt: 'Which view should open first?', choices: ['Tasks', 'Threads'] },
  { label: 'Rollout', prompt: 'How should we roll out the change?', choices: ['All at once', 'Start with a pilot'] },
];

export type PreviewAnswer = { text: string; files: File[] };

export function QuestionPreview({ submit, design }: { submit: (answers: PreviewAnswer[]) => void; design: string }) {
  const [current, setCurrent] = useState(0);
  const [variant, setVariant] = useState(design);
  const [rows, setRows] = useState(() => questions.map(() => ({ choice: '', custom: '', files: [] as File[] })));
  const [error, setError] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  const nav = useRef<HTMLDivElement>(null);
  const answers = rows.map(row => ({ text: row.choice || row.custom.trim(), files: row.files }));
  const count = answers.filter(a => a.text).length;
  const question = questions[current]!;
  const response = rows[current]!;

  function update(changes: Partial<typeof response>) {
    setRows(previous => previous.map((row, i) => i === current ? { ...row, ...changes } : row));
  }

  function attach(files: FileList) {
    const added = Array.from(files);
    if (rows.flatMap(row => row.files).length + added.length > MAX_COMMENT_IMAGES) {
      return setError('Attach up to six images across all answers.');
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
    <form className="question-preview" data-variant={variant}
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
      <div className="question-nav">
        <strong role="status">{count} of {questions.length} answered</strong>
        <select aria-label="Preview style" className="form-select form-select-compact" value={variant}
          onChange={event => {
            setVariant(event.target.value);
            const url = new URL(location.href);
            url.searchParams.set('ta-80-design', event.target.value);
            window.history.replaceState(null, '', url);
          }}>
          <option value="A">A · Steps</option>
          <option value="B">B · Checklist</option>
          <option value="C">C · Progress bar</option>
        </select>
      </div>
      <div className="question-body">
        <div className="question-index" ref={nav} role="group" aria-label="Questions"
          onKeyDown={event => {
            const last = questions.length - 1;
            const next = { ArrowLeft: Math.max(0, current - 1), ArrowRight: Math.min(last, current + 1),
              ArrowUp: Math.max(0, current - 1), ArrowDown: Math.min(last, current + 1),
              Home: 0, End: last }[event.key];
            if (next !== undefined) { event.preventDefault(); move(next); }
          }}>
          {questions.map((q, i) => {
            const answer = answers[i]!;
            return (
              <button key={q.label} type="button" tabIndex={current === i ? 0 : -1}
                data-answered={Boolean(answer.text)} aria-current={i === current ? 'step' : undefined}
                aria-label={`Question ${i + 1}, ${q.label}, ${answer.text ? 'answered' : 'unanswered'}, ${answer.files.length} images`}
                title={q.prompt} onClick={() => move(i)}>
                <span>{answer.text ? '✓' : i + 1}</span>
                {variant !== 'C' && <b>{q.label}</b>}
                {variant === 'B' && <small>{answer.text || 'Not answered'}</small>}
                {!!answer.files.length && <small>+{answer.files.length} img</small>}
              </button>
            );
          })}
        </div>
        <fieldset key={current}>
          <legend>{current + 1}. {question.prompt}</legend>
          {question.choices.map(choice => (
            <label key={choice}>
              <input type="radio" name="answer" checked={response.choice === choice}
                onChange={() => update({ choice, custom: '' })} />
              {choice}
            </label>
          ))}
          <textarea className="chat-compose-input" id="live-task-comment" rows={1}
            aria-label="Custom answer" placeholder="Type your own answer…"
            value={response.custom} onChange={event => update({ choice: '', custom: event.target.value })} />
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
        <button type="button" className="btn btn-ghost" onClick={() => picker.current?.click()}>+ Images for Q{current + 1}</button>
        <span className="form-help">Alt + 1–3 · Ctrl/⌘ + Enter</span>
        <button className="btn btn-primary" type="submit" disabled={count !== questions.length}>Submit</button>
      </div>
      <small className="form-help">Preview only · Ctrl/⌘ + Enter finds the first gap or submits when complete.</small>
    </form>
  );
}

function AnswerImage({ file }: { file: File }) {
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    const url = URL.createObjectURL(file);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return <a href={src} target="_blank" rel="noreferrer"><img src={src} alt={file.name} /></a>;
}

export function AnswerPreview({ answers }: { answers: PreviewAnswer[] }) {
  return (
    <ChatMessage role="user" header="You · Preview comment">
      {questions.map((q, i) => (
        <div className="preview-answer" key={q.prompt}>
          <strong>{q.prompt}</strong>
          <div>{answers[i]?.text}</div>
          {answers[i]?.files.map((file, index) => <AnswerImage key={index} file={file} />)}
        </div>
      ))}
    </ChatMessage>
  );
}
