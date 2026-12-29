import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { TaskPriority } from '@taskyard/protocol';
import { TaskLabelCreateFields, TaskLabelPills, type TaskLabelValues } from './task-label-fields.js';

function renderCreateFields(overrides: Partial<TaskLabelValues<TaskPriority | null>> = {}) {
  return renderToStaticMarkup(
    createElement(TaskLabelCreateFields, {
      value: {
        taskType: 'feature',
        priority: 'medium',
        category: '',
        ...overrides,
      },
      onChange: () => {},
      allowUnsetPriority: overrides.priority === null,
      categorySuggestions: ['Performance', 'UI'],
    }),
  );
}

describe('TaskLabelCreateFields', () => {
  it('orders priorities from critical down to unset for arrow navigation', () => {
    const html = renderCreateFields({ priority: null });
    const options = Array.from(html.matchAll(/<option[^>]*>([^<]+)<\/option>/g), match => match[1]);
    expect(options.slice(-5)).toEqual(['Critical', 'High', 'Medium', 'Low', 'No priority']);
  });

  it('labels the type and priority buttons separately on New task', () => {
    const html = renderToStaticMarkup(createElement(TaskLabelCreateFields, {
      value: { taskType: 'feature', priority: 'medium', category: '' },
      onChange: () => {},
      usePills: true,
    }));
    expect(html).toContain('aria-label="Type Feature"');
    expect(html).toContain('aria-label="Priority Medium"');
    for (const label of ['Type', 'Priority']) {
      const id = html.match(new RegExp('for="([^"]+)">' + label + '</label>'))?.[1];
      expect(id).toBeTruthy();
      expect(html).toContain('<button id="' + id + '"');
    }
  });

  it('shows a coloured swatch for the selected priority', () => {
    const html = renderCreateFields({ priority: 'high' });

    expect(html).toContain('ta35-priority-swatch priority-high');
  });

  it('shows the outlined swatch for unset priority in create fields and header selectors', () => {
    const createFields = renderCreateFields({ priority: null });
    const pills = renderToStaticMarkup(createElement(TaskLabelPills, {
      value: { taskType: 'feature', priority: null, category: '' },
      onChange: () => {},
      allowUnsetPriority: true,
    }));

    expect(createFields).toContain('ta35-priority-swatch priority-unset');
    expect(pills).toContain('ta35-priority-swatch priority-unset');
    expect(pills).toContain('No priority');
  });

  it('keeps category suggestions hidden until the input is focused', () => {
    const html = renderCreateFields();

    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('Category suggestions');
  });
});
