import { expect, it } from 'vitest';
import { createTestDb } from '@taskyard/test-utils';
import { createProject } from './projects.js';
import { createTask, getTaskDetail, nextTask, reviewTask, updateTask } from './tasks.js';

it.each(['ready', 'merge'] as const)('records review comments once and moves to %s', status => {
  const { db, cleanup } = createTestDb();
  try {
    const project = createProject(db, { name: 'Review' });
    const task = createTask(db, { project_id: project.id, title: 'Test', status: 'review' });
    updateTask(db, task.id, { assignee: 'Agent' });
    const version = getTaskDetail(db, task.id)!.review_version!;
    const submit = (text: string) => reviewTask(db, task.id, version, status, { actor: 'Peter', text });
    if (status === 'ready') expect(() => submit(' ')).toThrow('Feedback');
    const text = status === 'merge' ? '' : 'Adjust this';
    submit(text);
    expect(() => submit('Duplicate')).toThrow('review changed');
    const detail = getTaskDetail(db, task.id)!;
    expect(detail.status).toBe(status);
    expect(detail.assignee).toBeNull();
    expect(nextTask(db, project.id)?.id).toBe(task.id);
    expect(detail.activity.at(-1)).toMatchObject({ type: 'status_change', from: 'review', to: status });
    expect(detail.activity.filter(e => e.type === 'comment').map(e => e.text)).toEqual(text ? [text] : []);
  } finally {
    cleanup();
  }
});

it('rejects a previous review cycle and rolls back comments and status if image storage fails', () => {
  const { db, sqlite, cleanup } = createTestDb();
  try {
    const project = createProject(db, { name: 'Review' });
    const { id } = createTask(db, { project_id: project.id, title: 'Review', status: 'review' });
    const detail = () => getTaskDetail(db, id)!;
    const old = detail().review_version!;
    updateTask(db, id, { status: 'in_progress' });
    updateTask(db, id, { status: 'review' });
    const before = detail();
    const comment = { text: 'Looks good', actor: 'Peter' };
    expect(() => reviewTask(db, id, old, 'merge', comment)).toThrow('review changed');
    sqlite.exec("CREATE TRIGGER fail_image BEFORE INSERT ON comment_images BEGIN SELECT RAISE(ABORT, 'storage full'); END");
    const image = Buffer.from('test');
    expect(() => reviewTask(db, id, before.review_version!, 'merge', comment,
      [{ image, thumbnail: image, height: 1, width: 1 }])).toThrow('storage full');
    expect(detail()).toEqual(before);
    reviewTask(db, id, before.review_version!, 'merge', comment);
    expect(detail().activity.at(-2)).toMatchObject({ type: 'comment', ...comment });
  } finally {
    cleanup();
  }
});
