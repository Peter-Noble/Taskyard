import { useSearchParams } from 'next/navigation';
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
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);
  if (!variant || !['A', 'B', 'C'].includes(variant)) return null;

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
            onClick={() => { setSent(true); setOpen(false); }}>Send answers & resume</button>}
        {open && <button className="btn" onClick={() => setOpen(false)}>Close</button>}
      </div>
    </div>
  );
  return (
    <section style={{ flexShrink: 0, maxHeight: '55%', overflow: 'auto', padding: 14,
      borderLeft: '3px solid #36887b', background: '#36887b10', display: 'grid', gap: 12 }}>
      <div>Preview only · {['Inline', 'Dialog', 'One at a time'].map((name, i) => {
        const url = new URLSearchParams(params.toString());
        const letter = String.fromCharCode(65 + i);
        url.set('ta-80-design', letter);
        return <a key={name} className={'btn btn-sm ' + (letter === variant ? 'btn-primary' : '')}
          href={'?' + url.toString()}>{name}</a>;
      })}</div>
      {sent ? <div>Resumed · {answers.join(' · ')} <button className="btn" onClick={() => {
        setSent(false); setAnswers(['', '']); setStep(0);
      }}>Reset</button></div> : variant !== 'B' ? form : open ?
        <dialog ref={node => { if (node && !node.open) node.showModal(); }} onCancel={() => setOpen(false)}
          style={{ border: 0, borderRadius: 12 }}>{form}</dialog> :
        <button className="btn btn-primary" onClick={() => setOpen(true)}>Answer 2 questions…</button>}
    </section>
  );
}
