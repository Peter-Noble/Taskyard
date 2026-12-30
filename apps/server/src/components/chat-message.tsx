'use client';

import React, { useEffect, useRef } from 'react';
import type { FormEvent, ReactNode } from 'react';

export type ChatMessageRole = 'user' | 'assistant' | 'system';

export function ChatMessage({
  role = 'system',
  className,
  header,
  images,
  children,
}: {
  role?: ChatMessageRole;
  className?: string;
  header?: ReactNode;
  images?: ReactNode;
  children: ReactNode;
}) {
  return (
    <article className={`chat-msg ${className ?? `chat-msg-${role}`}`}>
      {header ? <header className="chat-msg-head">{header}</header> : null}
      {images}
      {(!images || children) && <div className="chat-msg-body">{children}</div>}
    </article>
  );
}

export function composerShortcut(event: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'ctrlKey' | 'metaKey' | 'repeat' | 'isComposing'>,
  reviewing: boolean) {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
  if (event.repeat) return 'ignore';
  if (!reviewing) return 'comment';
  return event.ctrlKey || event.metaKey ? 'merge' : 'feedback';
}

export function ChatCommentComposer({
  id,
  value,
  onChange,
  onSubmit,
  busy = false,
  maxLength,
  attachments,
  actions,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  onSubmit: (event: FormEvent) => void | Promise<void>;
  busy?: boolean;
  maxLength?: number;
  actions?: ReactNode;
  attachments?: { button: ReactNode; count: number; add: (files: FileList) => void };
}) {
  const canPost = !busy && Boolean(value.trim() || attachments?.count);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.style.height = '0px';
    input.style.height = `${input.scrollHeight}px`;
  }, [value]);

  return (
    <form className={actions ? 'chat-compose review-compose' : 'chat-compose'}
      onSubmit={event => {
        if (actions) event.preventDefault();
        else void onSubmit(event);
      }}
      onDragOver={attachments ? event => event.preventDefault() : undefined}
      onDrop={attachments ? event => {
        event.preventDefault();
        if (!busy) attachments.add(event.dataTransfer.files);
      } : undefined}
    >
      {attachments?.button}
      <label className="visually-hidden" htmlFor={id}>
        Add comment
      </label>
      <textarea
        ref={inputRef}
        id={id}
        className="chat-compose-input"
        value={value}
        disabled={busy && Boolean(attachments)}
        onPaste={event => {
          if (attachments && event.clipboardData.files.length) {
            event.preventDefault();
            attachments.add(event.clipboardData.files);
          }
        }}
        maxLength={maxLength}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          const action = composerShortcut(event.nativeEvent, Boolean(actions));
          if (!action) return;
          event.preventDefault();
          if (action === 'ignore') return;
          if (action !== 'comment') {
            event.currentTarget.form?.querySelector<HTMLButtonElement>(`[data-review-action="${action}"]`)?.click();
            return;
          }
          if (canPost) event.currentTarget.form?.requestSubmit();
        }}
        placeholder={actions ? 'Add feedback…' : 'Add a comment… Shift+Enter for a new line'}
        autoComplete="off"
        rows={1}
      />
      {actions ?? (
        <button type="submit" className="btn btn-primary chat-compose-send" disabled={!canPost}>
          {busy ? 'Posting…' : 'Comment'}
        </button>
      )}
    </form>
  );
}
