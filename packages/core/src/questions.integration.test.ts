import { expect, it } from 'vitest';
import { createTestDb } from '@taskyard/test-utils';
import { createProject } from './projects.js';
import { addTaskComment, askTaskQuestions, answerTaskQuestions, createTask, getTaskDetail,
  getTaskQuestions, getCommentImage } from './tasks.js';

it('persists linked replies atomically, retains open requests and looks up old results', () => {
  const { db, cleanup } = createTestDb();
  try {
    const project = createProject(db, { name: 'Questions' });
    const make = (title: string) => createTask(db, { project_id: project.id, title });
    const task = make('Defaults');
    const other = make('Other');
    const view = { id: 'view', title: 'First view?', options: ['Tasks', 'Threads'] };
    const ask = (questions: typeof view[]) => askTaskQuestions(db, task.short_id, 'Agent', { title: 'Defaults', questions });
    expect(() => ask([view, view])).toThrow('Duplicate');
    const request = ask([view, { ...view, id: 'next' }]);
    const firstUpdate = getTaskDetail(db, task.id)!.updated_at;
    const second = ask([view]);
    expect(getTaskDetail(db, task.id)!.updated_at).not.toBe(firstUpdate);
    const id = request.request_id;
    expect(() => getTaskQuestions(db, other.id, id)).toThrow('not found');
    const flood = () => {
      for (let i = 0; i < 51; i++) addTaskComment(db, task.id, { text: 'Unrelated' });
    };
    flood();
    expect(getTaskDetail(db, task.id)?.open_questions).toEqual([request, second]);
    const custom = { question_id: 'view', outcome: 'answered', text: 'Custom' };
    const skip = { question_id: 'next', outcome: 'skipped' };
    const image = Buffer.from('prepared');
    const answer = (rows: unknown[]) => answerTaskQuestions(db, task.id, id, 'Peter', rows,
      [[{ image, thumbnail: image, width: 1, height: 1 }]]);
    expect(() => answer([custom, custom])).toThrow('Invalid answer');
    expect(() => answer([custom, { ...skip, text: 'Not skipped' }])).toThrow('Invalid answer');
    expect(getTaskDetail(db, task.id)?.activity.at(-1)).toMatchObject({ text: 'Unrelated' });
    const result = answer([custom, skip]);
    expect(() => answer([custom, skip])).toThrow('already answered');
    const detail = getTaskDetail(db, task.id)!;
    expect(detail.status).toBe(task.status);
    expect(detail.open_questions).toEqual([second]);
    expect(detail.activity).toContainEqual(result);
    expect(detail.activity.slice(-2)).toMatchObject([
      { ...custom, type: 'comment', actor: 'Peter', request_id: id },
      { ...skip, type: 'comment', text: 'Skipped', request_id: id },
    ]);
    const imageId = result.answers[0]!.images![0]!.id;
    expect(getCommentImage(db, imageId, [project.id], false)?.data).toEqual(image);
    flood();
    expect(getTaskQuestions(db, task.id, id)).toEqual(result);
    expect(getTaskDetail(db, task.id)?.activity).not.toContainEqual(result);
  } finally {
    cleanup();
  }
});
