import { useRef, useState } from 'react';

export function ReviewPreview({ comment, images }: { comment: string; images: number }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [accept, setAccept] = useState(false);
  const [done, setDone] = useState(false);

  function preview(accepted: boolean) {
    setAccept(accepted);
    setDone(false);
    dialog.current?.showModal();
  }

  return (
    <div className="review-actions">
      <button type="button" className="btn btn-primary" onClick={() => preview(true)}>Accept…</button>
      <button type="button" className="btn" onClick={() => preview(false)}>Send back…</button>
      <dialog ref={dialog} className="review-confirm" aria-labelledby="review-title">
        <small className="form-label">Preview only · No changes saved</small>
        <h3 id="review-title">
          {done ? (accept ? 'Completed' : 'Ready for agent') :
            (accept ? 'Accept and complete this task?' : 'Send this task back to Ready for agent?')}
        </h3>
        {comment.trim() && <p>{comment}</p>}
        {images > 0 && <p>{images} {images === 1 ? 'image' : 'images'} attached</p>}
        {!done && !accept && !comment.trim() ? (
          <>
            <p>Enter a reason in the feedback box before sending this task back.</p>
            <button type="button" className="btn btn-primary" onClick={() => {
              dialog.current?.close();
              document.getElementById('live-task-comment')?.focus();
            }}>Add reason</button>
          </>
        ) : (
          <div className="review-actions">
            {!done && <button type="button" className="btn btn-primary" onClick={() => setDone(true)}>
              {accept ? 'Accept & complete' : 'Send back'}
            </button>}
            <button type="button" className="btn" onClick={() => dialog.current?.close()}>
              {done ? 'Close preview' : 'Cancel'}
            </button>
          </div>
        )}
      </dialog>
    </div>
  );
}
