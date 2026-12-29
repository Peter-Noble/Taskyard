import { useState } from 'react';
import { ChatMessage } from './chat-message';

const questions = [
  { prompt: 'Who should see the new dashboard?', choices: ['Everyone', 'Admins only'] },
  { prompt: 'Which view should open first?', choices: ['Tasks', 'Threads'] },
  { prompt: 'How should we roll out the change?', choices: ['All at once', 'Start with a pilot'] },
];

export function QuestionPreview({ submit, addImages }: {
  submit: (answers: string[]) => void;
  addImages: () => void;
}) {
  const [current, setCurrent] = useState(0);
  const [responses, setResponses] = useState(() => questions.map(() => ({ choice: '', custom: '' })));
  const answers = responses.map(r => r.choice || r.custom.trim());
  const count = answers.filter(Boolean).length;
  const question = questions[current]!;
  const response = responses[current]!;

  function update(choice: string, custom: string) {
    setResponses(rows => rows.map((row, i) => i === current ? { choice, custom } : row));
  }

  return (
    <form className="question-preview" onSubmit={event => {
      event.preventDefault();
      if (count === questions.length) submit(answers);
    }}>
      <div className="question-nav">
        {questions.map((q, i) => (
          <button key={q.prompt} type="button" className="btn"
            aria-current={i === current ? 'step' : undefined}
            aria-label={`Question ${i + 1}, ${answers[i] ? 'answered' : 'unanswered'}`}
            title={q.prompt} onClick={() => setCurrent(i)}>
            {i + 1} {answers[i] ? '✓' : '○'}
          </button>
        ))}
        <span role="status">{count} of {questions.length} answered</span>
      </div>
      <fieldset key={current}>
        <legend>{question.prompt}</legend>
        {question.choices.map(choice => (
          <label key={choice}>
            <input type="radio" name="answer" checked={response.choice === choice}
              onChange={() => update(choice, '')} />
            {choice}
          </label>
        ))}
        <textarea className="chat-compose-input" id="live-task-comment" rows={1}
          aria-label="Custom answer" placeholder="Type your own answer…"
          value={response.custom} onChange={event => update('', event.target.value)} />
      </fieldset>
      <div className="question-nav">
        <button type="button" className="btn btn-ghost" onClick={addImages}>+ Images</button>
        <span className="form-help">Preview only</span>
        <button className="btn btn-primary" type="submit" disabled={count !== questions.length}>Submit</button>
      </div>
    </form>
  );
}

export function AnswerPreview({ answers, images }: { answers: string[]; images: File[] }) {
  return (
    <ChatMessage role="user" header="You · Preview comment">
      {questions.map((q, i) => (
        <p key={q.prompt} style={{ whiteSpace: 'pre-wrap' }}><strong>{q.prompt}</strong><br />{answers[i]}</p>
      ))}
      {images.map((image, i) => <span key={i}>{image.name} </span>)}
    </ChatMessage>
  );
}
