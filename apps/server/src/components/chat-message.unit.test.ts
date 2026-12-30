import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ChatCommentComposer, ChatMessage, composerShortcut } from './chat-message.js';

function renderComposer(busy = false) {
  return renderToStaticMarkup(
    createElement(ChatCommentComposer, {
      id: 'task-comment',
      value: 'A comment',
      onChange: () => {},
      onSubmit: () => {},
      busy,
    }),
  );
}

describe('ChatCommentComposer', () => {
  it('uses a single-row textarea with browser suggestions disabled', () => {
    const html = renderComposer();

    expect(html).toContain('<textarea');
    expect(html).toContain('rows="1"');
    expect(html).toContain('autoComplete="off"');
  });

  it('disables submission and shows pending feedback while busy', () => {
    const html = renderComposer(true);

    expect(html).toContain('disabled=""');
    expect(html).toContain('Posting…');
  });
});

describe('task comment attachments', () => {
  it('places images before text and omits the body on image-only comments', () => {
    const images = createElement('img', { alt: 'Preview' });
    const render = (children: string) => renderToStaticMarkup(createElement(ChatMessage, { images, children }));
    expect(render('')).not.toContain('chat-msg-body');
    expect(render('Details')).toMatch(/<img.*chat-msg-body.*Details/);
  });

  it('allows submitting an attached image without a caption', () => {
    const html = renderToStaticMarkup(createElement(ChatCommentComposer, {
      id: 'attachment', value: '', onChange: () => {}, onSubmit: () => {},
      attachments: { count: 1, add: () => {}, button: null },
    }));
    expect(html).not.toContain('disabled');
  });
});

it('reserves merge shortcuts for reviews and leaves newlines and composition alone', () => {
  const enter = { key: 'Enter', ctrlKey: false, metaKey: false, shiftKey: false, repeat: false, isComposing: false };
  expect(composerShortcut(enter, true)).toBe('feedback');
  expect(composerShortcut({ ...enter, ctrlKey: true }, true)).toBe('merge');
  expect(composerShortcut({ ...enter, metaKey: true }, true)).toBe('merge');
  expect(composerShortcut({ ...enter, ctrlKey: true }, false)).toBe('comment');
  expect(composerShortcut({ ...enter, shiftKey: true }, true)).toBeUndefined();
  expect(composerShortcut({ ...enter, isComposing: true }, true)).toBeUndefined();
  expect(composerShortcut({ ...enter, repeat: true }, true)).toBe('ignore');
});
