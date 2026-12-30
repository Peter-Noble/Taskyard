import { useRef, useState } from 'react';

import './review-preview.css';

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
      <button type="button" className="btn btn-primary" data-review-action="merge" aria-keyshortcuts="Control+Enter Meta+Enter" onClick={() => preview(true)}>Ready to merge <kbd>Ctrl/⌘ ↵</kbd></button>
      <button type="button" className="btn" disabled={!comment.trim()} data-review-action="feedback" aria-keyshortcuts="Enter" onClick={() => preview(false)}>Send feedback <kbd>↵</kbd></button>
      <dialog ref={dialog} className="review-confirm" aria-labelledby="review-title">
        <small className="form-label">Preview only · No changes saved</small>
        <h3 id="review-title">
          {done ? (accept ? 'Ready to merge' : 'Ready for agent') :
            (accept ? 'Mark this task ready to merge?' : 'Send feedback and return this task to Ready for agent?')}
        </h3>
        {comment.trim() && <p>{comment}</p>}
        {images > 0 && <p>{images} {images === 1 ? 'image' : 'images'} attached</p>}
        <div className="review-actions">
          {!done && <button type="button" className="btn btn-primary" onClick={() => setDone(true)}>
            {accept ? 'Ready to merge' : 'Send feedback'}
          </button>}
          <button type="button" className="btn" onClick={() => dialog.current?.close()}>
            {done ? 'Close preview' : 'Cancel'}
          </button>
        </div>
      </dialog>
    </div>
  );
}
