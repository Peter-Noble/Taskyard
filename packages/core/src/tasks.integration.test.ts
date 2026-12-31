import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { taskActivity } from '@taskyard/db';
import { createTestDb } from '@taskyard/test-utils';
import { createProject } from './projects.js';
import {
  addTaskDecision,
  addTaskDependency,
  claimTask,
  composeThreadPrompt,
  createTask,
  getTaskDetail,
  listPendingDecisions,
  listProjectDecisions,
  markDecisionsExported,
  nextTask,
  removeTaskDecision,
  TaskError,
  taskPrefixFromName,
  updateTask,
  updateTaskDecision,
} from './tasks.js';

describe('task board', () => {
  it('compacts adjacent corrections without crossing actors, comments or an hour', () => {
    const ctx = createTestDb();
    try {
      const project = createProject(ctx.db, { name: 'Taskyard' });
      const task = createTask(ctx.db, { project_id: project.id, title: 'Review' });
      const move = (from: string, to: string, seconds: number, actor = 'Peter') =>
        ctx.db.insert(taskActivity).values({
          taskId: task.id, actor, kind: 'status', timestamp: new Date(seconds * 1000),
          payload: JSON.stringify({ from, to }),
        }).run();
      move('waiting', 'backlog', 1);
      move('backlog', 'in_progress', 3601);
      const before = getTaskDetail(ctx.db, task.id)!.activity;
      move('in_progress', 'completed', 3602);
      move('completed', 'in_progress', 3603);
      expect(getTaskDetail(ctx.db, task.id)!.activity).toEqual(before);
      move('in_progress', 'review', 7202);
      move('review', 'ready', 7203, 'Agent');
      ctx.db.insert(taskActivity).values({
        taskId: task.id, actor: 'Agent', kind: 'comment', timestamp: new Date(7204000),
        payload: JSON.stringify({ text: 'Pause' }),
      }).run();
      move('ready', 'open', 7205, 'Agent');
      expect(getTaskDetail(ctx.db, task.id)?.activity).toMatchObject([
        { from: 'waiting', to: 'in_progress' },
        { from: 'in_progress', to: 'review' },
        { from: 'review', to: 'ready' },
        { type: 'comment' },
        { from: 'ready', to: 'open' },
      ]);
    } finally {
      ctx.cleanup();
    }
  });

  it('builds a short prefix and includes the CLI contract in thread prompts', () => {
    expect(taskPrefixFromName('Taskyard')).toBe('TA');
    expect(taskPrefixFromName('Invoice parser')).toBe('IP');
    const prompt = composeThreadPrompt('Do the work', {
      short_id: 'TA-1',
      title: 'Ship it',
      description: 'Now',
    });
    expect(prompt).toContain('Do the work');
    expect(prompt).toContain('taskyard task claim');
    expect(prompt).toContain('.taskyard/project.json');
    expect(prompt).toContain('.taskyard/decisions.md');
    expect(prompt).toContain('TASKYARD_SESSION=autonomous');
    expect(prompt).toContain('taskyard task decision add --task <id> --choice');
    expect(prompt).toContain('still true in the code that remains');
    expect(prompt).toContain('prompt details this task removes');
    expect(prompt).toContain('taskyard task status <id> waiting --reason "..."');
    expect(prompt).toContain('even if the task is still `open`');
    expect(prompt).toContain('`review` when the work is finished and only final sign-off remains');
  });

  it('moves legacy ready tasks to open only once and preserves later approvals', { timeout: 20000 }, () => {
    const ctx = createTestDb();
    try {
      const project = createProject(ctx.db, { name: 'Migration' });
      const task = createTask(ctx.db, { project_id: project.id, title: 'Legacy', status: 'ready' });
      const waiting = createTask(ctx.db, { project_id: project.id, title: 'Paused', status: 'waiting' });
      const migrate = () => execFileSync(process.execPath, [
        fileURLToPath(new URL('../../db/scripts/migrate-mvp.mjs', import.meta.url)),
      ], { env: { ...process.env, TASKYARD_DB_PATH: ctx.path } });
      ctx.sqlite.prepare('DELETE FROM data_migrations WHERE name = ?').run('task-open-default');
      migrate();
      expect(getTaskDetail(ctx.db, task.id)?.status).toBe('open');
      expect(getTaskDetail(ctx.db, waiting.id)?.status).toBe('waiting');
      expect(nextTask(ctx.db, project.id)).toBeNull();
      updateTask(ctx.db, task.id, { status: 'ready' });
      migrate();
      expect(nextTask(ctx.db, project.id)?.id).toBe(task.id);
    } finally {
      ctx.cleanup();
    }
  });

  it('assigns short ids, claims, dependencies, and exports decisions after completion', () => {
    const ctx = createTestDb();
    try {
      const project = createProject(ctx.db, { name: 'Taskyard' });
      const first = createTask(ctx.db, { project_id: project.id, title: 'Schema' });
      const second = createTask(ctx.db, {
        project_id: project.id,
        title: 'API',
        description: 'Routes',
        task_type: 'design',
      });

      expect(first.short_id).toBe('TA-1');
      expect(first.status).toBe('open');
      expect(nextTask(ctx.db, project.id)).toBeNull();
      expect(() => claimTask(ctx.db, first.id, 'agent-a')).toThrow(/must be ready/);
      updateTask(ctx.db, second.id, { status: 'ready' });
      addTaskDependency(ctx.db, second.id, first.id);
      expect(nextTask(ctx.db, project.id)).toBeNull();
      updateTask(ctx.db, first.id, { status: 'ready' });
      expect(first.task_type).toBe('feature');
      expect(first.priority).toBe('medium');
      expect(first.category).toBeNull();
      expect(second.short_id).toBe('TA-2');
      expect(second.task_type).toBe('design');

      const labeled = updateTask(ctx.db, first.short_id, {
        task_type: 'bug',
        priority: 'critical',
        category: 'Performance',
      });
      expect(labeled?.task_type).toBe('bug');
      expect(labeled?.priority).toBe('critical');
      expect(labeled?.category).toBe('Performance');

      expect(nextTask(ctx.db, project.id)?.short_id).toBe('TA-1');
      expect(() => claimTask(ctx.db, 'TA-2', 'agent-a')).toThrow(/blocked by TA-1/);

      const claimed = claimTask(ctx.db, 'TA-1', 'agent-a');
      expect(claimed?.status).toBe('in_progress');
      expect(claimed?.assignee).toBe('agent-a');
      expect(() => claimTask(ctx.db, 'TA-1', 'agent-b')).toThrow(TaskError);
      try {
        claimTask(ctx.db, 'TA-1', 'agent-b');
      } catch (err) {
        expect(err).toBeInstanceOf(TaskError);
        expect((err as TaskError).statusCode).toBe(409);
      }

      expect(updateTask(ctx.db, 'TA-1', { status: 'waiting' })?.status).toBe('waiting');
      expect(getTaskDetail(ctx.db, 'TA-1')?.activity.some(item => item.type === 'comment')).toBe(false);
      updateTask(ctx.db, 'TA-1', { status: 'completed' });
      expect(nextTask(ctx.db, project.id)?.short_id).toBe('TA-2');

      const decision = addTaskDecision(ctx.db, 'TA-2', {
        choice: 'One worktree per thread',
        why: 'Agents must not share a dirty checkout',
      });
      expect(decision?.id).toBe('D-001');
      expect(listPendingDecisions(ctx.db, project.id)).toEqual([]);

      updateTask(ctx.db, 'TA-2', { status: 'completed' });
      expect(listPendingDecisions(ctx.db, project.id).map((item) => item.id)).toEqual(['D-001']);
      markDecisionsExported(ctx.db, project.id, ['D-001']);
      expect(listPendingDecisions(ctx.db, project.id)).toEqual([]);
      expect(listProjectDecisions(ctx.db, project.id).map((item) => item.id)).toEqual(['D-001']);

      const other = createProject(ctx.db, { name: 'Taskyard notes' });
      const third = createTask(ctx.db, { project_id: other.id, title: 'Elsewhere' });
      expect(third.short_id).toBe('TN-1');

      expect(() => addTaskDependency(ctx.db, 'TA-1', 'TA-1')).toThrow(/itself/);
    } finally {
      ctx.cleanup();
    }
  });

  it('records brief updates and statement decisions on the task', () => {
    const ctx = createTestDb();
    try {
      const project = createProject(ctx.db, { name: 'Taskyard' });
      const task = createTask(ctx.db, { project_id: project.id, title: 'Clean up the task view', description: 'Old brief' });
      updateTask(ctx.db, task.id, { description: 'New brief' });
      updateTask(ctx.db, task.id, { title: 'Task details', actor: 'Agent' });
      updateTask(ctx.db, task.id, { title: ' Task details ' });
      const decision = addTaskDecision(ctx.db, task.id, { choice: 'Keep the header on one line' });
      expect(decision?.why).toBe('');
      const removed = removeTaskDecision(ctx.db, task.id, decision!.id);
      const detail = getTaskDetail(ctx.db, task.id);
      expect(removed?.decisions).toEqual([]);
      expect(detail?.activity.map((item) => (item.type === 'change' ? item.summary : item.type))).toEqual([
        'set the brief',
        'updated the brief',
        'renamed the task',
        'added a decision',
        'removed a decision',
      ]);
      expect(detail?.activity.filter((item) => item.type === 'change').map((item) => item.detail)).toEqual([
        'Old brief',
        'New brief',
        'Clean up the task view → Task details',
        'Keep the header on one line',
        'Keep the header on one line',
      ]);
    } finally {
      ctx.cleanup();
    }
  });

  it('edits decisions in place and keeps edits scoped to their owning task', () => {
    const ctx = createTestDb();
    try {
      const project = createProject(ctx.db, { name: 'Taskyard' });
      const task = createTask(ctx.db, { project_id: project.id, title: 'First task', status: 'completed' });
      const other = createTask(ctx.db, { project_id: project.id, title: 'Second task' });
      const decision = addTaskDecision(ctx.db, task.id, {
        choice: 'Original choice', why: 'Original rationale', status: 'rejected',
      })!;
      markDecisionsExported(ctx.db, project.id, [decision.id]);
      const [exported] = listProjectDecisions(ctx.db, project.id);

      expect(() => updateTaskDecision(ctx.db, other.id, decision.id, { choice: 'Wrong task' })).toThrow('Decision not found');
      expect(() => updateTaskDecision(ctx.db, task.id, decision.id, { choice: ' ' })).toThrow('choice is required');
      expect(updateTaskDecision(ctx.db, task.short_id, decision.id, { choice: ' Revised choice ' }, 'Peter'))
        .toEqual({ ...exported, choice: 'Revised choice' });
      const edited = updateTaskDecision(ctx.db, task.id, decision.id, { why: '' }, 'Peter');
      expect(edited).toEqual({ ...exported, choice: 'Revised choice', why: '' });
      expect(listProjectDecisions(ctx.db, project.id)).toEqual([edited]);
      expect(listPendingDecisions(ctx.db, project.id)).toEqual([]);

      updateTaskDecision(ctx.db, task.id, decision.id, { why: '' }, 'Peter');
      const edits = getTaskDetail(ctx.db, task.id)?.activity.filter(
        (item) => item.type === 'change' && item.summary === 'edited a decision',
      );
      expect(edits).toHaveLength(2);
      expect(edits?.map((item) => item.actor)).toEqual(['Peter', 'Peter']);
    } finally {
      ctx.cleanup();
    }
  });

  it('restores a brief history entry for a task that predates it', () => {
    const ctx = createTestDb();
    try {
      const project = createProject(ctx.db, { name: 'Taskyard' });
      const task = createTask(ctx.db, {
        project_id: project.id,
        title: 'Already described',
        description: 'The brief that was never logged',
      });
      ctx.db.delete(taskActivity).where(eq(taskActivity.taskId, task.id)).run();
      const detail = getTaskDetail(ctx.db, task.id);
      expect(detail?.activity).toEqual([
        expect.objectContaining({
          type: 'change',
          summary: 'set the brief',
          detail: 'The brief that was never logged',
        }),
      ]);
    } finally {
      ctx.cleanup();
    }
  });

  it('holds a review task for a person and keeps dependents blocked', () => {
    const ctx = createTestDb();
    try {
      const project = createProject(ctx.db, { name: 'Taskyard' });
      const done = createTask(ctx.db, { project_id: project.id, title: 'Finished work' });
      const follower = createTask(ctx.db, { project_id: project.id, title: 'Follows the review', status: 'ready' });
      updateTask(ctx.db, done.short_id, { status: 'review' });
      addTaskDependency(ctx.db, follower.short_id, done.short_id);
      expect(nextTask(ctx.db, project.id)).toBeNull();
      expect(getTaskDetail(ctx.db, follower.short_id)?.blocked).toBe(true);
      expect(() => claimTask(ctx.db, follower.short_id, 'agent-a')).toThrow(/blocked by/);
      expect(() => claimTask(ctx.db, done.short_id, 'agent-a')).toThrow(/must be ready/);
    } finally {
      ctx.cleanup();
    }
  });

  it('surfaces merge tasks in next, releases the claim, and keeps dependents blocked', () => {
    const ctx = createTestDb();
    try {
      const project = createProject(ctx.db, { name: 'Taskyard' });
      const older = createTask(ctx.db, { project_id: project.id, title: 'Older ready work', status: 'ready' });
      const approved = createTask(ctx.db, { project_id: project.id, title: 'Approved work', status: 'ready' });
      const follower = createTask(ctx.db, { project_id: project.id, title: 'Follows the merge', status: 'ready' });

      claimTask(ctx.db, approved.short_id, 'agent-a');
      updateTask(ctx.db, approved.short_id, { status: 'merge' });

      // Moving to merge releases the work claim so any agent can pick up the merge.
      expect(getTaskDetail(ctx.db, approved.short_id)?.assignee).toBeNull();

      addTaskDependency(ctx.db, follower.short_id, approved.short_id);
      expect(getTaskDetail(ctx.db, follower.short_id)?.blocked).toBe(true);

      // task next surfaces the unclaimed merge task ahead of older ready tasks.
      expect(nextTask(ctx.db, project.id)?.short_id).toBe(approved.short_id);

      const claimed = claimTask(ctx.db, approved.short_id, 'agent-b');
      expect(claimed?.status).toBe('in_progress');
      expect(claimed?.assignee).toBe('agent-b');

      updateTask(ctx.db, approved.short_id, { status: 'completed' });
      expect(getTaskDetail(ctx.db, follower.short_id)?.blocked).toBe(false);
      expect(nextTask(ctx.db, project.id)?.short_id).toBe(older.short_id);
    } finally {
      ctx.cleanup();
    }
  });

  it('rejects a dependency cycle', () => {
    const ctx = createTestDb();
    try {
      const project = createProject(ctx.db, { name: 'Cycle' });
      const a = createTask(ctx.db, { project_id: project.id, title: 'A' });
      const b = createTask(ctx.db, { project_id: project.id, title: 'B' });
      addTaskDependency(ctx.db, a.id, b.id);
      expect(() => addTaskDependency(ctx.db, b.id, a.id)).toThrow(/cycle/);
    } finally {
      ctx.cleanup();
    }
  });
});
