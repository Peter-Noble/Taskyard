import { expect, it } from 'vitest';
import { createTestDb } from '@taskyard/test-utils';
import { createProject } from './projects.js';
import { createTask, getTaskDetail, reviewTask, updateTask } from './tasks.js';

it.each(['ready', 'merge'] as const)('records review comments once and moves to %s', status => {
  const { db, cleanup } = createTestDb();
  try {
    const project = createProject(db, { name: 'Review' });
    const task = createTask(db, { project_id: project.id, title: 'Test', status: 'review' });
    updateTask(db, task.id, { assignee: 'Agent' });
    const submit = (text: string) => reviewTask(db, task.id, status, { actor: 'Peter', text });
    if (status === 'ready') expect(() => submit(' ')).toThrow('Feedback');
    const text = status === 'merge' ? '' : 'Adjust this';
    submit(text);
    expect(() => submit('Duplicate')).toThrow('no longer');
    const detail = getTaskDetail(db, task.id)!;
    expect(detail.status).toBe(status);
    expect(detail.assignee).toBe(status === 'merge' ? null : 'Agent');
    expect(detail.activity.at(-1)).toMatchObject({ type: 'status_change', from: 'review', to: status });
    expect(detail.activity.filter(e => e.type === 'comment').map(e => e.text)).toEqual(text ? [text] : []);
  } finally {
    cleanup();
  }
});
