import type { Task } from '@taskyard/protocol';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TaskGroupedList } from './task-grouped-list';
import { defaultTaskRailFilter, sortTasksForRail, FILTER_STATUS_OPTIONS, taskPassesRailFilter, type TaskRailSort } from './task-rail-filter';

function task(id: number, overrides: Partial<Task>): Task {
  return {
    id: String(id),
    short_id: `TA-${id}`,
    project_id: 'project',
    parent_id: null,
    parent_short_id: null,
    title: 'Task',
    description: '',
    status: 'ready',
    task_type: 'feature',
    priority: 'high',
    category: null,
    assignee: null,
    blocked: false,
    created_at: '2026-11-01T00:00:00Z',
    updated_at: '2026-11-01T00:00:00Z',
    ...overrides,
  };
}

it('shows Open and all other unfinished tasks by default', () => {
  const filter = defaultTaskRailFilter();
  for (const { id: status } of FILTER_STATUS_OPTIONS) {
    expect(taskPassesRailFilter(task(1, { status }), filter), status)
      .toBe(status !== 'completed' && status !== 'cancelled');
  }
});

describe('sortTasksForRail', () => {
  it('uses blocked state and status to break ties in the default priority sort', () => {
    const tasks = [
      task(6, { status: 'waiting', blocked: true }),
      task(7, { status: 'review', priority: 'medium' }),
      task(5, { status: 'in_progress', updated_at: '2026-11-03T00:00:00Z' }),
      task(4, { status: 'backlog' }),
      task(3, { status: 'ready' }),
      task(2, { status: 'waiting' }),
      task(8, { status: 'review', updated_at: '2026-11-02T00:00:00Z' }),
      task(1, { status: 'review' }),
      task(9, { status: 'merge' }),
      task(10, { status: 'completed' }),
      task(11, { status: 'cancelled' }),
    ];

    expect(sortTasksForRail(tasks, defaultTaskRailFilter().sort).map(({ id }) => id))
      .toEqual(['2', '9', '8', '1', '5', '3', '4', '10', '11', '6', '7']);
  });
});

it('ranks categories by their first top-level task in the selected sort', () => {
  const tasks = [
    task(1, { category: 'Accounts', priority: 'low', title: 'Fix billing' }),
    task(2, { category: 'Accounts', priority: 'critical', parent_id: '1', title: 'Check invoices' }),
    task(3, { category: 'Web', priority: 'high', title: 'Update navigation' }),
    task(4, { priority: 'medium', title: 'Review feedback' }),
  ];

  function categoryOrder(sort: TaskRailSort) {
    const sorted = sortTasksForRail(tasks, sort);
    const markup = renderToStaticMarkup(createElement(TaskGroupedList, {
      groupBy: 'category',
      tasks: sorted,
      roots: sorted.filter(({ parent_id }) => parent_id === null),
      renderTask: ({ title }) => title,
    }));
    return [...markup.matchAll(/<section[^>]+aria-label="([^"]+)"/g)].map((match) => match[1]);
  }

  expect(categoryOrder('priority_desc')).toEqual(['Web', 'Uncategorized', 'Accounts']);
  expect(categoryOrder('title_asc')).toEqual(['Accounts', 'Uncategorized', 'Web']);
});

it('lists all statuses with Open first in the task filter', () => {
  expect(FILTER_STATUS_OPTIONS.map(({ label }) => label)).toEqual([
    'Open',
    'Waiting',
    'Ready to merge',
    'Ready to review',
    'In progress',
    'Ready for agent',
    'Backlog',
    'Completed',
    'Cancelled',
  ]);
});
