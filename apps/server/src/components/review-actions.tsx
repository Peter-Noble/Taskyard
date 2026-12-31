export function ReviewActions({ comment, busy, submit }: {
  comment: string;
  busy: boolean;
  submit: (status: 'merge' | 'ready') => void;
}) {
  return (
    <div className="review-actions">
      <button type="button" className="btn btn-primary" disabled={busy} data-review-action="merge"
        aria-keyshortcuts="Control+Enter Meta+Enter" onClick={() => submit('merge')}>
        Ready to merge
      </button>
      <button type="button" className="btn" disabled={busy || !comment.trim()} data-review-action="feedback"
        aria-keyshortcuts="Enter" onClick={() => submit('ready')}>Send feedback</button>
    </div>
  );
}
