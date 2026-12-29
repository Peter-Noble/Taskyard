import { useRef, useState } from 'react';

import './review-preview.css';

function Badge() {
  return <span className="badge badge-task-review">Ready to review</span>;
}

export function ReviewHeading({ design }: { design: string }) {
  return (
    <div className="review-heading">
      {design === 'A' && <Badge />}
      {design === 'B' && <><Badge /><strong>Approve the work or send it back with feedback.</strong></>}
      {design === 'C' && <strong>Review feedback</strong>}
      <select aria-label="Preview style" value={design} className="form-select form-select-compact"
        onChange={event => {
          const url = new URL(location.href);
          url.searchParams.set('ta-22-design', event.target.value);
          window.history.replaceState(null, '', url);
        }}>
        <option value="A">A · Heading</option>
        <option value="B">B · Banner</option>
        <option value="C">C · Actions</option>
      </select>
    </div>
  );
}

export function ReviewPreview({ comment, images, design }: { comment: string; images: number; design: string }) {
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
      {design === 'C' && <Badge />}
      <button type="button" className="btn btn-primary" onClick={() => preview(true)}>Ready to merge</button>
      <button type="button" className="btn" disabled={!comment.trim()} onClick={() => preview(false)}>Send feedback</button>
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
