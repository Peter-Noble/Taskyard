import { useSearchParams } from 'next/navigation';
import { useState } from 'react';

export function ReviewPreview() {
  const params = useSearchParams();
  const variant = params.get('ta-22-design');
  const [open, setOpen] = useState(false);
  const [reject, setReject] = useState(false);
  const [reason, setReason] = useState('');
  const [result, setResult] = useState('');
  if (!variant || !['A', 'B', 'C'].includes(variant)) return null;

  const controls = (
    <div style={{ display: 'grid', gap: 10 }}>
      <strong>{reject ? 'What needs changing?' : 'Ready to review'}</strong>
      {reject || variant === 'C' ? (
        <textarea className="form-input" placeholder="Reason for rejection" value={reason}
          onChange={e => setReason(e.target.value)} />
      ) : null}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {!reject && <button className="btn btn-primary" onClick={() => setResult('Completed')}>Accept & complete</button>}
        {reject || variant === 'C' ?
          <button className="btn" disabled={!reason.trim()} onClick={() => setResult('Ready · ' + reason)}>Send back to Ready</button> :
          <button className="btn" onClick={() => setReject(true)}>Reject…</button>}
        {(reject || open) && <button className="btn" onClick={() => { setReject(false); setOpen(false); }}>Cancel</button>}
      </div>
    </div>
  );
  return (
    <section style={{ flexShrink: 0, maxHeight: "50%", overflow: "auto", padding: 14, borderLeft: '3px solid #36887b', background: '#36887b10', display: 'grid', gap: 12 }}>
      <div>Preview only · {['Inline', 'Dialog', 'Feedback first'].map((name, i) =>
        <a key={name} className={'btn btn-sm ' + (variant === 'ABC'[i] ? 'btn-primary' : '')}
          href={(() => { const url = new URLSearchParams(params.toString()); url.set('ta-22-design', 'ABC'[i]); return '?' + url.toString(); })()}>{name}</a>)}</div>
      {result ? <div>{result} <button className="btn" onClick={() => { setOpen(false); setReject(false); setReason(''); setResult(''); }}>Reset</button></div> :
        variant !== 'B' ? controls :
        open ? <dialog ref={node => { if (node && !node.open) node.showModal(); }} onCancel={() => { setOpen(false); setReject(false); }} style={{ border: 0, borderRadius: 12 }}>{controls}</dialog> :
        <button className="btn btn-primary" onClick={() => setOpen(true)}>Review task…</button>}
    </section>
  );
}
