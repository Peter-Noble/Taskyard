import { useRef } from 'react';

export function ReviewActions({ comment, images, busy, submit }: {
  comment: string;
  images: number;
  busy: boolean;
  submit: (status: 'merge' | 'ready') => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <div className="review-actions">
      <button type="button" className="btn btn-primary" disabled={busy} data-review-action="merge"
        aria-keyshortcuts="Control+Enter Meta+Enter" onClick={() => dialog.current?.showModal()}>
        Ready to merge
      </button>
      <button type="button" className="btn" disabled={busy || !comment.trim()} data-review-action="feedback"
        aria-keyshortcuts="Enter" onClick={() => submit('ready')}>Send feedback</button>
      <dialog ref={dialog} className="review-confirm" aria-labelledby="review-title"
        onKeyDown={event => {
          if (event.key === 'Enter' && (event.repeat || event.ctrlKey || event.metaKey)) event.preventDefault();
        }}>
        <h3 id="review-title">Mark this task ready to merge?</h3>
        {comment.trim() && <p>{comment}</p>}
        {images > 0 && <p>{images} {images === 1 ? 'image' : 'images'} attached</p>}
        <div className="review-actions">
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => {
            dialog.current?.close();
            submit('merge');
          }}>Ready to merge</button>
          <button type="button" className="btn" onClick={() => dialog.current?.close()}>Cancel</button>
        </div>
      </dialog>
    </div>
  );
}
