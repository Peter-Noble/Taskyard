import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { ChatMessage } from './chat-message';

export function ReviewPreview() {
  const params = useSearchParams();
  const variant = params.get('ta-22-design');
  const [reject, setReject] = useState(false);
  const [reason, setReason] = useState('');
  const [result, setResult] = useState('');
  if (!variant || !['A', 'B'].includes(variant)) return null;

  const url = new URLSearchParams(params.toString());
  url.set('ta-22-design', variant === 'A' ? 'B' : 'A');
  return (
    <ChatMessage role="assistant" header={<>
      <strong>Agent · Review requested</strong>
      <a href={'?' + url}>Preview only · Try {variant === 'A' ? 'feedback first' : 'quick actions'}</a>
    </>}>
      <section style={{ display: 'grid', gap: 10 }}>
        {result ? (
          <div>{result} <button className="btn btn-sm" onClick={() => {
            setReject(false); setReason(''); setResult('');
          }}>Reset</button></div>
        ) : <>
          <strong>{reject ? 'What needs changing?' : 'My changes are ready. Can you review them?'}</strong>
          {(reject || variant === 'B') && (
            <textarea className="form-textarea" rows={2} aria-label="Reason for rejection"
              placeholder="Describe the changes you need…" value={reason}
              onChange={event => setReason(event.target.value)} />
          )}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {!reject && <button className="btn btn-primary" onClick={() => setResult('Accepted · Completed')}>Accept & complete</button>}
            {reject || variant === 'B' ?
              <button className="btn" disabled={!reason.trim()} onClick={() => setResult('Ready for agent · ' + reason.trim())}>Send back to Ready</button> :
              <button className="btn" onClick={() => setReject(true)}>Request changes…</button>}
            {reject && <button className="btn" onClick={() => setReject(false)}>Cancel</button>}
          </div>
        </>}
      </section>
    </ChatMessage>
  );
}
