import { useSearchParams } from 'next/navigation';
import { ChatMessage } from './chat-message';
import { useState } from 'react';

const questions = [
  { prompt: 'Who should see the new dashboard?', choices: ['Everyone', 'Admins only'] },
  { prompt: 'Which view should open first?', choices: ['Tasks', 'Threads'] },
];

export function QuestionPreview() {
  const params = useSearchParams();
  const variant = params.get('ta-80-design');
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState(['', '']);
  const [sent, setSent] = useState(false);
  if (!variant || !['A', 'C'].includes(variant)) return null;

  const form = (
    <div style={{ display: 'grid', gap: 10 }}>
      <strong>{variant === 'C' ? `Question ${step + 1} of 2` : 'Agent needs your input'}</strong>
      {questions.map(({ prompt, choices }, index) => {
        if (variant === 'C' && step !== index) return null;
        const answer = (text: string) => setAnswers(answers.map((v, i) => i === index ? text : v));
        return (
          <div key={prompt}>
            <label>{prompt}
              <input className="form-input" placeholder="Type an answer or choose below"
                value={answers[index]} onChange={event => answer(event.target.value)} />
            </label>
            {choices.map(choice => (
              <button key={choice} className="btn btn-sm" aria-pressed={answers[index] === choice}
                onClick={() => answer(choice)}>{choice}</button>
            ))}
          </div>
        );
      })}
      <div>
        {variant === 'C' && step === 1 && <button className="btn" onClick={() => setStep(0)}>Back</button>}
        {variant === 'C' && step === 0 ?
          <button className="btn btn-primary" disabled={!answers[0]?.trim()} onClick={() => setStep(1)}>Next</button> :
          <button className="btn btn-primary" disabled={answers.some(a => !a.trim())}
            onClick={() => setSent(true)}>Send answers &amp; resume</button>}
      </div>
    </div>
  );

  const url = new URLSearchParams(params.toString());
  url.set('ta-80-design', variant === 'A' ? 'C' : 'A');
  return (
    <ChatMessage role="assistant" header={<>
      <strong>Agent · Questions</strong>
      <a href={'?' + url}>Preview only · Try {variant === 'A' ? 'one at a time' : 'all questions'}</a>
    </>}>
      <section>
        {sent ? <div>Resumed · {answers.join(' · ')} <button className="btn btn-sm" onClick={() => {
          setSent(false); setAnswers(['', '']); setStep(0);
        }}>Reset</button></div> : form}
      </section>
    </ChatMessage>
  );
}
