import { threads, commentImages, projects, taskActivity, taskDecisions, taskDependencies, tasks } from '@taskyard/db';
import { and, asc, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import type { TaskyardDb } from '@taskyard/db';
import { TASK_PRIORITIES, TASK_TYPES } from '@taskyard/protocol';
import type {
  AddTaskCommentRequest,
  AddTaskDecisionRequest,
  CreateTaskRequest,
  DecisionStatus,
  Task,
  TaskActivity,
  QuestionSet,
  TaskAnswer,
  TaskDecision,
  TaskDetail,
  TaskLink,
  TaskPriority,
  TaskStatus,
  TaskType,
  UpdateTaskDecisionRequest,
  UpdateTaskRequest,
} from '@taskyard/protocol';
import { formatTask, formatTaskActivity, formatTaskChild } from './format.js';
import { getProjectById } from './projects.js';
import { TASK_CLI_CONTRACT } from './task-cli-contract.js';

export { TASK_CLI_CONTRACT };

export class TaskError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'TaskError';
    this.statusCode = statusCode;
  }
}

const TASK_STATUSES: TaskStatus[] = [
  'backlog',
  'open',
  'ready',
  'in_progress',
  'review',
  'merge',
  'waiting',
  'completed',
  'cancelled',
];

const OPEN_DEPENDENCY_STATUSES: TaskStatus[] = [
  'backlog',
  'open',
  'ready',
  'in_progress',
  'review',
  'merge',
  'waiting',
];

export function taskPrefixFromName(name: string): string {
  const words = name.split(/[^A-Za-z0-9]+/).filter(Boolean);
  let prefix: string;
  if (words.length >= 2) {
    prefix = `${words[0]![0]}${words[1]![0]}`;
  } else if (words[0]) {
    const letters = words[0].replace(/[^A-Za-z]/g, '');
    prefix = (letters.slice(0, 2) || 'T').toUpperCase();
  } else {
    prefix = 'T';
  }
  prefix = prefix.toUpperCase();
  if (prefix.length < 2) prefix = `${prefix}X`.slice(0, 2);
  return prefix;
}

export function appendTaskCliContract(prompt: string): string {
  return `${prompt.trim()}\n\n${TASK_CLI_CONTRACT}`;
}

export function buildPromptFromTask(task: {
  short_id?: string;
  title: string;
  description: string;
}): string {
  const heading = task.short_id ? `# Task ${task.short_id}: ${task.title}` : `# Task: ${task.title}`;
  const parts = [heading];
  if (task.description.trim()) {
    parts.push('', task.description.trim());
  }
  return parts.join('\n');
}

export function composeThreadPrompt(
  userPrompt: string | undefined,
  task: { short_id?: string; title: string; description: string } | null,
): string {
  const base = userPrompt?.trim()
    ? userPrompt.trim()
    : task
      ? buildPromptFromTask(task)
      : '';
  if (!base) return '';
  // D-002
  return appendTaskCliContract(base);
}

function assertTaskStatus(status: string): TaskStatus {
  if (!TASK_STATUSES.includes(status as TaskStatus)) {
    throw new TaskError(`Invalid status: ${status}`);
  }
  return status as TaskStatus;
}

function assertTaskType(taskType: string): TaskType {
  if (!TASK_TYPES.includes(taskType as TaskType)) {
    throw new TaskError(`Invalid task_type: ${taskType}`);
  }
  return taskType as TaskType;
}

function assertTaskPriority(priority: string): TaskPriority {
  if (!TASK_PRIORITIES.includes(priority as TaskPriority)) {
    throw new TaskError(`Invalid priority: ${priority}`);
  }
  return priority as TaskPriority;
}

function normalizeCategory(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function getTaskRow(db: TaskyardDb, idOrShort: string) {
  const key = idOrShort.trim();
  const byId = db.select().from(tasks).where(eq(tasks.id, key)).get();
  if (byId) return byId;
  const byShort = db.select().from(tasks).where(eq(tasks.shortId, key)).get();
  if (byShort) return byShort;
  return db.select().from(tasks).where(eq(tasks.shortId, key.toUpperCase())).get();
}

export function getTaskProjectId(db: TaskyardDb, id: string) {
  return getTaskRow(db, id)?.projectId;
}

function recordChange(
  db: TaskyardDb,
  taskId: string,
  actor: string,
  summary: string,
  detail?: string,
  timestamp?: Date,
) {
  db.insert(taskActivity)
    .values({
      taskId,
      kind: 'change',
      actor,
      payload: JSON.stringify(detail ? { summary, detail } : { summary }),
      ...(timestamp ? { timestamp } : {}),
    })
    .run();
}

const BRIEF_CHANGE_SUMMARIES = new Set(['set the brief', 'updated the brief']);

function hasBriefEvent(db: TaskyardDb, taskId: string, brief: string): boolean {
  const rows = db.select().from(taskActivity).where(eq(taskActivity.taskId, taskId)).all();
  return rows.some((row) => {
    if (row.kind !== 'change') return false;
    try {
      const payload = JSON.parse(row.payload) as { summary?: unknown; detail?: unknown };
      return (
        typeof payload.summary === 'string' &&
        BRIEF_CHANGE_SUMMARIES.has(payload.summary) &&
        typeof payload.detail === 'string' &&
        payload.detail.trim() === brief
      );
    } catch {
      return false;
    }
  });
}

/** Older tasks stored a brief without a history entry. Record the current text once, at creation time. */
function ensureBriefHistory(db: TaskyardDb, row: typeof tasks.$inferSelect) {
  const brief = (row.description ?? '').trim();
  if (!brief || hasBriefEvent(db, row.id, brief)) return;
  recordChange(db, row.id, 'user', 'set the brief', brief, row.createdAt ?? undefined);
}

function listRecentActivity(db: TaskyardDb, taskId: string, limit = 50): TaskActivity[] {
  const entries = db
    .select()
    .from(taskActivity)
    .where(eq(taskActivity.taskId, taskId))
    .orderBy(desc(taskActivity.timestamp), desc(taskActivity.id))
    .limit(limit)
    .all()
    .map(formatTaskActivity)
    .reverse();

  // Retain older open cards and the original card for any recent reply.
  const recent = new Set(entries.filter(e => e.type === 'question_set').map(e => e.request_id));
  const replies = entries.flatMap(e => e.type === 'comment' && e.request_id ? [Number(e.request_id)] : []);
  const older = db.select().from(taskActivity).where(and(eq(taskActivity.taskId, taskId),
    eq(taskActivity.kind, 'question_set'), or(sql`json_extract(${taskActivity.payload}, '$.answers') IS NULL`,
      inArray(taskActivity.id, replies)))).orderBy(asc(taskActivity.id)).all()
    .filter(row => !recent.has(String(row.id))).map(formatTaskActivity);
  const history: TaskActivity[] = [...older];
  // Cancel immediate reversals before folding corrections so the prior timestamp survives.
  const retained: TaskActivity[] = [];
  for (const entry of entries) {
    const previous = retained.at(-1);
    if (entry.type === 'status_change' && previous?.type === 'status_change' &&
        entry.from === previous.to && entry.to === previous.from &&
        entry.actor === previous.actor &&
        Date.parse(entry.created_at) - Date.parse(previous.created_at) <= 60 * 60 * 1000) {
      retained.pop();
    } else {
      retained.push(entry);
    }
  }
  for (const entry of retained) {
    const last = history.at(-1);
    if (
      entry.type === 'status_change' && last?.type === 'status_change' &&
      entry.actor === last.actor && entry.from === last.to &&
      Date.parse(entry.created_at) - Date.parse(last.created_at) <= 60 * 60 * 1000
    ) {
      last.to = entry.to;
      last.created_at = entry.created_at;
    } else {
      history.push(entry);
    }
  }
  return history.filter(entry => entry.type !== 'status_change' || entry.from !== entry.to);
}

function blockedIdSet(db: TaskyardDb, taskIds: string[]): Set<string> {
  const blocked = new Set<string>();
  if (taskIds.length === 0) return blocked;
  const deps = db
    .select()
    .from(taskDependencies)
    .where(inArray(taskDependencies.taskId, taskIds))
    .all();
  if (deps.length === 0) return blocked;
  const depIds = [...new Set(deps.map((dep) => dep.dependsOnTaskId))];
  const depRows = db.select().from(tasks).where(inArray(tasks.id, depIds)).all();
  const open = new Set(
    depRows.filter((row) => OPEN_DEPENDENCY_STATUSES.includes(row.status as TaskStatus)).map((row) => row.id),
  );
  for (const dep of deps) {
    if (open.has(dep.dependsOnTaskId)) blocked.add(dep.taskId);
  }
  return blocked;
}

function parentShortIds(db: TaskyardDb, parentIds: string[]): Map<string, string> {
  if (parentIds.length === 0) return new Map();
  const rows = db.select().from(tasks).where(inArray(tasks.id, parentIds)).all();
  return new Map(rows.map((row) => [row.id, row.shortId]));
}

function toTask(
  db: TaskyardDb,
  row: typeof tasks.$inferSelect,
  blocked: Set<string>,
  parents: Map<string, string>,
): Task {
  return formatTask(row, {
    blocked: blocked.has(row.id),
    parent_short_id: row.parentId ? (parents.get(row.parentId) ?? null) : null,
  });
}

function linkFromRow(row: typeof tasks.$inferSelect): TaskLink {
  return {
    id: row.id,
    short_id: row.shortId,
    title: row.title,
    status: row.status as TaskStatus,
  };
}

function ensureTaskPrefix(db: TaskyardDb, projectId: string): string {
  const project = db.select().from(projects).where(eq(projects.id, projectId)).get();
  if (!project) throw new TaskError(`Project not found: ${projectId}`);
  if (project.taskPrefix) return project.taskPrefix;

  const used = new Set(
    db
      .select({ taskPrefix: projects.taskPrefix })
      .from(projects)
      .all()
      .map((row) => row.taskPrefix)
      .filter((prefix): prefix is string => Boolean(prefix)),
  );
  let prefix = taskPrefixFromName(project.name);
  if (used.has(prefix)) {
    let n = 2;
    while (used.has(`${prefix}${n}`)) n += 1;
    prefix = `${prefix}${n}`;
  }
  db.update(projects).set({ taskPrefix: prefix }).where(eq(projects.id, projectId)).run();
  return prefix;
}

function allocateShortId(db: TaskyardDb, projectId: string): string {
  const prefix = ensureTaskPrefix(db, projectId);
  const project = db.select().from(projects).where(eq(projects.id, projectId)).get();
  if (!project) throw new TaskError(`Project not found: ${projectId}`);
  const next = (project.nextTaskNumber ?? 0) + 1;
  db.update(projects).set({ nextTaskNumber: next }).where(eq(projects.id, projectId)).run();
  return `${prefix}-${next}`;
}

function allocateDecisionId(db: TaskyardDb, projectId: string): string {
  const project = db.select().from(projects).where(eq(projects.id, projectId)).get();
  if (!project) throw new TaskError(`Project not found: ${projectId}`);
  const next = (project.nextDecisionNumber ?? 0) + 1;
  db.update(projects)
    .set({ nextDecisionNumber: next })
    .where(eq(projects.id, projectId))
    .run();
  return `D-${String(next).padStart(3, '0')}`;
}

export function listTasks(
  db: TaskyardDb,
  filters?: { projectId?: string; projectIds?: string[]; status?: TaskStatus; parentId?: string | null },
) {
  const conditions = [];
  if (filters?.projectId) {
    conditions.push(eq(tasks.projectId, filters.projectId));
  }
  if (filters?.projectIds) {
    conditions.push(inArray(tasks.projectId, filters.projectIds));
  }
  if (filters?.status) {
    conditions.push(eq(tasks.status, filters.status));
  }
  if (filters && 'parentId' in filters) {
    conditions.push(
      filters.parentId == null ? isNull(tasks.parentId) : eq(tasks.parentId, filters.parentId),
    );
  }

  const rows =
    conditions.length > 0
      ? db
          .select()
          .from(tasks)
          .where(and(...conditions))
          .orderBy(desc(tasks.updatedAt))
          .all()
      : db.select().from(tasks).orderBy(desc(tasks.updatedAt)).all();

  const blocked = blockedIdSet(
    db,
    rows.map((row) => row.id),
  );
  const parents = parentShortIds(
    db,
    rows.map((row) => row.parentId).filter((id): id is string => Boolean(id)),
  );
  return rows.map((row) => toTask(db, row, blocked, parents));
}

export function listProjectTaskDependencies(db: TaskyardDb, projectId: string) {
  return db
    .select({ taskId: taskDependencies.taskId, dependsOnId: taskDependencies.dependsOnTaskId })
    .from(taskDependencies)
    .innerJoin(tasks, eq(tasks.id, taskDependencies.taskId))
    .where(eq(tasks.projectId, projectId))
    .orderBy(taskDependencies.taskId, taskDependencies.dependsOnTaskId)
    .all();
}

function decisionsForTask(db: TaskyardDb, taskId: string, taskShortId: string): TaskDecision[] {
  return db
    .select()
    .from(taskDecisions)
    .where(eq(taskDecisions.taskId, taskId))
    .orderBy(asc(taskDecisions.createdAt))
    .all()
    .map((row) => formatDecision(row, taskShortId));
}

function formatDecision(
  row: typeof taskDecisions.$inferSelect,
  taskShortId: string,
): TaskDecision {
  return {
    id: row.shortId,
    task_id: row.taskId,
    task_short_id: taskShortId,
    project_id: row.projectId,
    choice: row.choice,
    why: row.why,
    status: row.status as DecisionStatus,
    exported_at: row.exportedAt ? row.exportedAt.toISOString() : null,
    created_at: row.createdAt ? row.createdAt.toISOString() : new Date().toISOString(),
  };
}

function dependencyLinks(db: TaskyardDb, taskId: string): { blockedBy: TaskLink[]; blocks: TaskLink[] } {
  const blockedRows = db
    .select()
    .from(taskDependencies)
    .where(eq(taskDependencies.taskId, taskId))
    .all();
  const blocksRows = db
    .select()
    .from(taskDependencies)
    .where(eq(taskDependencies.dependsOnTaskId, taskId))
    .all();
  const ids = [
    ...blockedRows.map((row) => row.dependsOnTaskId),
    ...blocksRows.map((row) => row.taskId),
  ];
  const related =
    ids.length === 0 ? [] : db.select().from(tasks).where(inArray(tasks.id, ids)).all();
  const byId = new Map(related.map((row) => [row.id, row]));
  return {
    blockedBy: blockedRows
      .map((row) => byId.get(row.dependsOnTaskId))
      .filter((row): row is typeof tasks.$inferSelect => Boolean(row))
      .map(linkFromRow),
    blocks: blocksRows
      .map((row) => byId.get(row.taskId))
      .filter((row): row is typeof tasks.$inferSelect => Boolean(row))
      .map(linkFromRow),
  };
}

export function getTaskDetail(db: TaskyardDb, id: string): TaskDetail | null {
  const row = getTaskRow(db, id);
  if (!row) return null;
  ensureBriefHistory(db, row);
  const blocked = blockedIdSet(db, [row.id]);
  const parents = parentShortIds(db, row.parentId ? [row.parentId] : []);
  const children = db
    .select()
    .from(tasks)
    .where(eq(tasks.parentId, row.id))
    .orderBy(asc(tasks.createdAt))
    .all()
    .map(formatTaskChild);
  const links = dependencyLinks(db, row.id);
  // Read the version first so a concurrent update cannot authorize unseen activity.
  const reviewVersion = row.status === 'review'
    ? db.select({ version: lastActivityId(row.id) }).from(tasks).where(eq(tasks.id, row.id)).get()?.version
    : undefined;
  const activity = listRecentActivity(db, row.id);
  return {
    ...toTask(db, row, blocked, parents),
    activity,
    ...(reviewVersion !== undefined ? { review_version: reviewVersion } : {}),
    open_questions: activity.filter((entry): entry is QuestionSet => entry.type === 'question_set' && !entry.answers),
    children,
    blocked_by: links.blockedBy,
    blocks: links.blocks,
    decisions: decisionsForTask(db, row.id, row.shortId),
  };
}

export function getTaskById(db: TaskyardDb, id: string) {
  const detail = getTaskDetail(db, id);
  return detail;
}

export function createTask(db: TaskyardDb, req: CreateTaskRequest, actor = 'user') {
  const project = getProjectById(db, req.project_id);
  if (!project) throw new TaskError(`Project not found: ${req.project_id}`);

  const title = req.title.trim();
  if (!title) throw new TaskError('title is required');

  let parentUuid: string | null = null;
  if (req.parent_id) {
    const parent = getTaskRow(db, req.parent_id);
    if (!parent) throw new TaskError(`Parent task not found: ${req.parent_id}`);
    if (parent.projectId !== req.project_id) {
      throw new TaskError('Parent task must belong to the same project');
    }
    parentUuid = parent.id;
  }

  const status = req.status ? assertTaskStatus(req.status) : 'open';
  const taskType = req.task_type ? assertTaskType(req.task_type) : 'feature';
  const priority = req.priority ? assertTaskPriority(req.priority) : 'medium';
  const category = normalizeCategory(req.category);
  const description = req.description?.trim() ?? '';
  const id = randomUUID();
  const now = new Date();

  db.transaction((tx) => {
    const shortId = allocateShortId(tx, req.project_id);
    tx.insert(tasks)
      .values({
        id,
        shortId,
        projectId: req.project_id,
        parentId: parentUuid,
        title,
        description,
        status,
        taskType,
        priority,
        category,
        createdAt: now,
        updatedAt: now,
      })
      .run();
  });

  if (description) recordChange(db, id, actor.trim() || 'user', 'set the brief', description, now);

  return getTaskById(db, id)!;
}

export function updateTask(
  db: TaskyardDb,
  id: string,
  req: UpdateTaskRequest,
  actor = 'user',
) {
  const existing = getTaskRow(db, id);
  if (!existing) return null;

  const values: Partial<typeof tasks.$inferInsert> = { updatedAt: new Date() };
  const who = req.actor?.trim() || actor;

  if (req.title !== undefined) {
    const title = req.title.trim();
    if (!title) throw new TaskError('title is required');
    if (title !== existing.title) values.title = title;
  }

  if (req.description !== undefined) {
    const description = req.description.trim();
    if (description !== (existing.description ?? '')) {
      values.description = description;
      recordChange(db, existing.id, who, 'updated the brief', description);
    }
  }

  if (req.assignee !== undefined) {
    const assignee = req.assignee?.trim() ?? '';
    values.assignee = assignee ? assignee : null;
  }

  if (req.task_type !== undefined) {
    values.taskType = assertTaskType(req.task_type);
  }

  if (req.priority !== undefined) {
    values.priority = assertTaskPriority(req.priority);
  }

  if (req.category !== undefined) {
    values.category = normalizeCategory(req.category);
  }

  if (req.status !== undefined) {
    const next = assertTaskStatus(req.status);
    const reason = req.wait_reason?.trim();
    if (next === 'waiting' && existing.status !== 'waiting' && reason) {
      db.insert(taskActivity)
        .values({
          taskId: existing.id,
          kind: 'comment',
          actor: who,
          payload: JSON.stringify({ text: reason }),
        })
        .run();
    }
    if (next !== existing.status) {
      db.insert(taskActivity)
        .values({
          taskId: existing.id,
          kind: 'status',
          actor: who,
          payload: JSON.stringify({ from: existing.status, to: next }),
        })
        .run();
      values.status = next;
      // Moving to merge releases the work claim so any agent can pick up the merge. D-003
      if (next === 'merge' && req.assignee === undefined) {
        values.assignee = null;
      }
    }
  }

  if (Object.keys(values).length === 1) {
    return getTaskById(db, existing.id);
  }

  db.update(tasks).set(values).where(eq(tasks.id, existing.id)).run();
  if (values.title) recordChange(db, existing.id, who, 'renamed the task', `${existing.title} → ${values.title}`);
  return getTaskById(db, existing.id);
}

export type PreparedImage = { image: Buffer; thumbnail: Buffer; width: number; height: number };

export function addTaskComment(db: TaskyardDb, id: string, req: AddTaskCommentRequest, files: PreparedImage[] = []) {
  const existing = getTaskRow(db, id);
  if (!existing) return null;
  return db.transaction(tx => insertComment(tx, existing.id, req, files));
}

// Keep fractional Unix seconds for the dashboard poll even on consecutive writes.
const activityUpdatedAt = sql`max(round(coalesce(${tasks.updatedAt}, 0) * 1000) + 1, round(unixepoch('subsec') * 1000)) / 1000.0`;

function insertComment(tx: Pick<TaskyardDb, 'insert' | 'update'>, taskId: string, req: AddTaskCommentRequest,
  files: PreparedImage[], link?: Pick<TaskAnswer, 'request_id' | 'question_id' | 'outcome'>, touchTask = true) {
  const text = req.text.trim();
  if (!text && !files.length) throw new TaskError('text is required');
  const images = files.map(({ image, width, height }) => ({
    id: randomUUID(), width, height, bytes: image.length,
  }));
  const now = new Date();
  const inserted = tx.insert(taskActivity).values({
    taskId,
    kind: 'comment',
    actor: req.actor?.trim() || 'user',
    payload: JSON.stringify({ ...link, text, images: images.length ? images : undefined }),
    timestamp: now,
  }).returning().get();
  files.forEach(({ image, thumbnail }, i) => {
    tx.insert(commentImages).values({ id: images[i]!.id, activityId: inserted.id, image, thumbnail }).run();
  });
  if (touchTask) tx.update(tasks).set({ updatedAt: link ? activityUpdatedAt : now }).where(eq(tasks.id, taskId)).run();
  return formatTaskActivity(inserted);
}

// Activity IDs distinguish review cycles even when both status changes occur in one second.
function lastActivityId(taskId: string) {
  return sql<number>`(select coalesce(max(id), 0) from task_activity where task_id = ${taskId})`;
}

export function reviewTask(db: TaskyardDb, id: string, version: number, status: 'ready' | 'merge',
  comment: AddTaskCommentRequest, files: PreparedImage[] = []) {
  const task = getTaskRow(db, id);
  if (!task) throw new TaskError('Task not found', 404);
  if (status === 'ready' && !comment.text.trim()) throw new TaskError('Feedback is required');
  db.transaction(tx => {
    const result = tx.update(tasks).set({
      // Both outcomes must be discoverable by task next. D-003
      status, updatedAt: activityUpdatedAt, assignee: null,
    }).where(and(eq(tasks.id, task.id), eq(tasks.status, 'review'), eq(lastActivityId(task.id), version))).run();
    if (!result.changes) throw new TaskError('The review changed. Refresh and check the latest activity before submitting.', 409);
    if (comment.text.trim() || files.length) insertComment(tx, task.id, comment, files, undefined, false);
    tx.insert(taskActivity).values({
      taskId: task.id, kind: 'status', actor: comment.actor || 'user',
      payload: JSON.stringify({ from: 'review', to: status }),
    }).run();
  });
}

function requiredText(value: unknown, max: number): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
    throw new TaskError(`Expected 1 to ${max} characters`);
  }
  return value.trim();
}

export function askTaskQuestions(db: TaskyardDb, id: string, actor: string, input: unknown): QuestionSet {
  const task = getTaskRow(db, id);
  if (!task) throw new TaskError('Task not found', 404);
  const body = input as Partial<QuestionSet> | null;
  const title = requiredText(body?.title, 200);
  if (!Array.isArray(body?.questions) || !body.questions.length || body.questions.length > 9) {
    throw new TaskError('Provide 1 to 9 questions');
  }
  const questions = body.questions.map(q => {
    const id = requiredText(q?.id, 64);
    const label = requiredText(q.label ?? id, 64);
    const title = requiredText(q.title, 1000);
    if (!Array.isArray(q.options) || q.options.length > 12) throw new TaskError('Provide up to 12 options');
    const options = q.options.map(option => requiredText(option, 500));
    if (new Set(options).size !== options.length) throw new TaskError('Duplicate option');
    return { id, label, title, options };
  });
  if (new Set(questions.map(q => q.id)).size !== questions.length) throw new TaskError('Duplicate question ID');
  const thread_id = body.thread_id === undefined ? undefined : requiredText(body.thread_id, 128);
  if (thread_id && !db.select({ id: threads.id }).from(threads)
    .where(and(eq(threads.id, thread_id), eq(threads.projectId, task.projectId))).get()) {
    throw new TaskError('Unknown project thread');
  }
  return db.transaction(tx => {
    const row = tx.insert(taskActivity).values({
      taskId: task.id, actor, kind: 'question_set', payload: JSON.stringify({ title, questions, thread_id }),
    }).returning().get();
    tx.update(tasks).set({ updatedAt: activityUpdatedAt }).where(eq(tasks.id, task.id)).run();
    return formatTaskActivity(row) as QuestionSet;
  });
}

export function getTaskQuestions(db: TaskyardDb, id: string, requestId: string): QuestionSet {
  const task = getTaskRow(db, id);
  const row = task && /^[1-9]\d{0,14}$/.test(requestId) && db.select().from(taskActivity)
    .where(and(eq(taskActivity.id, Number(requestId)), eq(taskActivity.taskId, task.id),
      eq(taskActivity.kind, 'question_set'))).get();
  if (!row) throw new TaskError('Question set not found', 404);
  return formatTaskActivity(row) as QuestionSet;
}

export function answerTaskQuestions(db: TaskyardDb, id: string, requestId: string, actor: string,
  input: unknown, uploads: PreparedImage[][] = []) {
  const request = getTaskQuestions(db, id, requestId);
  if (request.answers) throw new TaskError('Questions already answered', 409);
  if (!Array.isArray(input) || input.length !== request.questions.length || uploads.length > input.length) {
    throw new TaskError('Answer or skip every question');
  }
  const task = getTaskRow(db, id)!;
  return db.transaction(tx => {
    const answers = request.questions.map((question, index) => {
      const answer = input[index];
      const files = uploads[index] ?? [];
      const outcome = answer?.outcome;
      if (answer?.question_id !== question.id || (outcome !== 'skipped' && outcome !== 'answered') ||
        (outcome === 'skipped' && (answer.text || files.length))) throw new TaskError('Invalid answer');
      const text = outcome === 'skipped' ? 'Skipped' : requiredText(answer.text, 10000);
      const link = { request_id: requestId, question_id: question.id, outcome };
      const entry = insertComment(tx, task.id, { actor, text }, files, link);
      if (entry.type !== 'comment') throw new TaskError('Comment creation failed');
      return { ...entry, ...link };
    });
    // Roll back the comments and images if another responder got here first.
    const result = tx.update(taskActivity).set({
      payload: JSON.stringify({ title: request.title, questions: request.questions, thread_id: request.thread_id, answers }),
    }).where(and(eq(taskActivity.id, Number(requestId)), eq(taskActivity.taskId, task.id),
      eq(taskActivity.kind, 'question_set'), sql`json_extract(${taskActivity.payload}, '$.answers') IS NULL`)).run();
    if (!result.changes) throw new TaskError('Questions already answered', 409);
    return { ...request, answers };
  });
}

export function getCommentImage(db: TaskyardDb, id: string, projectIds: string[], thumbnail: boolean) {
  return db.select({ projectId: tasks.projectId, data: thumbnail ? commentImages.thumbnail : commentImages.image })
    .from(commentImages)
    .innerJoin(taskActivity, eq(commentImages.activityId, taskActivity.id))
    .innerJoin(tasks, eq(taskActivity.taskId, tasks.id))
    .where(and(eq(commentImages.id, id), inArray(tasks.projectId, projectIds))).get();
}

function incompleteBlockers(db: TaskyardDb, taskId: string): TaskLink[] {
  return dependencyLinks(db, taskId).blockedBy.filter((link) =>
    OPEN_DEPENDENCY_STATUSES.includes(link.status),
  );
}

export function claimTask(db: TaskyardDb, id: string, assignee: string, actor?: string) {
  const existing = getTaskRow(db, id);
  if (!existing) return null;

  const name = assignee.trim();
  if (!name) throw new TaskError('assignee is required');

  if (existing.assignee && existing.assignee !== name) {
    throw new TaskError(`Task is already claimed by ${existing.assignee}`, 409);
  }
  if (existing.status === 'completed' || existing.status === 'cancelled') {
    throw new TaskError(`Cannot claim a ${existing.status} task`);
  }
  if (existing.status === 'in_progress' && existing.assignee === name) {
    return getTaskDetail(db, existing.id);
  }
  if (existing.status !== 'ready' && existing.status !== 'merge') {
    throw new TaskError(`Task must be ready or merge to claim (current status: ${existing.status})`);
  }

  const blockers = incompleteBlockers(db, existing.id);
  if (blockers.length > 0) {
    throw new TaskError(
      `Task is blocked by ${blockers.map((blocker) => blocker.short_id).join(', ')}`,
    );
  }

  return updateTask(db, existing.id, { status: 'in_progress', assignee: name, actor: actor ?? name }, actor ?? name);
}

export function nextTask(db: TaskyardDb, projectId: string): TaskDetail | null {
  const project = getProjectById(db, projectId);
  if (!project) throw new TaskError(`Project not found: ${projectId}`);

  const rows = db
    .select()
    .from(tasks)
    .where(
      and(
        eq(tasks.projectId, projectId),
        inArray(tasks.status, ['ready', 'merge']),
        or(isNull(tasks.assignee), eq(tasks.assignee, '')),
      ),
    )
    // Merge tasks finish accepted work and unblock dependents, so they go first.
    .orderBy(sql`CASE WHEN ${tasks.status} = 'merge' THEN 0 ELSE 1 END`, asc(tasks.createdAt))
    .all();

  for (const row of rows) {
    if (incompleteBlockers(db, row.id).length === 0) {
      return getTaskDetail(db, row.id);
    }
  }
  return null;
}

function wouldCycle(db: TaskyardDb, taskId: string, dependsOnId: string): boolean {
  const stack = [dependsOnId];
  const seen = new Set<string>();
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current === taskId) return true;
    if (seen.has(current)) continue;
    seen.add(current);
    const edges = db
      .select()
      .from(taskDependencies)
      .where(eq(taskDependencies.taskId, current))
      .all();
    for (const edge of edges) stack.push(edge.dependsOnTaskId);
  }
  return false;
}

export function addTaskDependency(db: TaskyardDb, id: string, dependsOn: string) {
  const task = getTaskRow(db, id);
  if (!task) return null;
  const other = getTaskRow(db, dependsOn);
  if (!other) throw new TaskError(`Task not found: ${dependsOn}`);
  if (task.id === other.id) throw new TaskError('A task cannot depend on itself');
  if (task.projectId !== other.projectId) {
    throw new TaskError('Dependencies must stay in the same project');
  }
  if (wouldCycle(db, task.id, other.id)) {
    throw new TaskError('That dependency would create a cycle');
  }

  const existing = db
    .select()
    .from(taskDependencies)
    .where(
      and(eq(taskDependencies.taskId, task.id), eq(taskDependencies.dependsOnTaskId, other.id)),
    )
    .get();
  if (!existing) {
    db.insert(taskDependencies)
      .values({ taskId: task.id, dependsOnTaskId: other.id })
      .run();
  }
  return getTaskDetail(db, task.id);
}

export function removeTaskDependency(db: TaskyardDb, id: string, dependsOn: string) {
  const task = getTaskRow(db, id);
  if (!task) return null;
  const other = getTaskRow(db, dependsOn);
  if (!other) throw new TaskError(`Task not found: ${dependsOn}`);
  db.delete(taskDependencies)
    .where(
      and(eq(taskDependencies.taskId, task.id), eq(taskDependencies.dependsOnTaskId, other.id)),
    )
    .run();
  return getTaskDetail(db, task.id);
}

export function addTaskDecision(db: TaskyardDb, id: string, req: AddTaskDecisionRequest) {
  const task = getTaskRow(db, id);
  if (!task) return null;
  const choice = req.choice.trim();
  const why = req.why?.trim() ?? '';
  if (!choice) throw new TaskError('choice is required');
  const status: DecisionStatus = req.status === 'rejected' ? 'rejected' : 'accepted';
  const actor = req.actor?.trim() || 'user';

  const decisionId = randomUUID();
  const now = new Date();
  db.transaction((tx) => {
    const shortId = allocateDecisionId(tx, task.projectId);
    tx.insert(taskDecisions)
      .values({
        id: decisionId,
        shortId,
        taskId: task.id,
        projectId: task.projectId,
        choice,
        why,
        status,
        createdAt: now,
      })
      .run();
  });

  recordChange(db, task.id, actor, 'added a decision', choice);
  db.update(tasks).set({ updatedAt: now }).where(eq(tasks.id, task.id)).run();
  const row = db.select().from(taskDecisions).where(eq(taskDecisions.id, decisionId)).get()!;
  return formatDecision(row, task.shortId);
}

function getTaskDecisionRow(db: TaskyardDb, taskId: string, decisionId: string) {
  const key = decisionId.trim();
  return db
    .select()
    .from(taskDecisions)
    .where(and(
      eq(taskDecisions.taskId, taskId),
      or(eq(taskDecisions.id, key), eq(taskDecisions.shortId, key)),
    ))
    .get();
}

export function updateTaskDecision(
  db: TaskyardDb,
  id: string,
  decisionId: string,
  req: UpdateTaskDecisionRequest,
  actor = 'user',
) {
  const choiceUpdate = req.choice?.trim();
  const whyUpdate = req.why?.trim();
  if (choiceUpdate === '') throw new TaskError('choice is required');
  if (choiceUpdate === undefined && whyUpdate === undefined) {
    throw new TaskError('Provide choice or why');
  }

  return db.transaction((tx) => {
    const task = getTaskRow(tx, id);
    if (!task) return null;
    const decision = getTaskDecisionRow(tx, task.id, decisionId);
    if (!decision) throw new TaskError('Decision not found', 404);

    const choice = choiceUpdate ?? decision.choice;
    const why = whyUpdate ?? decision.why;
    if (choice === decision.choice && why === decision.why) {
      return formatDecision(decision, task.shortId);
    }

    const now = new Date();
    tx.update(taskDecisions).set({ choice, why }).where(eq(taskDecisions.id, decision.id)).run();
    recordChange(tx, task.id, actor.trim() || 'user', 'edited a decision', `${decision.shortId} — ${choice}`, now);
    tx.update(tasks).set({ updatedAt: now }).where(eq(tasks.id, task.id)).run();
    return formatDecision({ ...decision, choice, why }, task.shortId);
  });
}

export function removeTaskDecision(db: TaskyardDb, id: string, decisionId: string, actor = 'user') {
  const task = getTaskRow(db, id);
  if (!task) return null;
  const decision = getTaskDecisionRow(db, task.id, decisionId);
  if (!decision) throw new TaskError('Decision not found');

  db.delete(taskDecisions).where(eq(taskDecisions.id, decision.id)).run();
  recordChange(db, task.id, actor.trim() || 'user', 'removed a decision', decision.choice);
  db.update(tasks).set({ updatedAt: new Date() }).where(eq(tasks.id, task.id)).run();
  return getTaskDetail(db, task.id);
}

export function listProjectDecisions(
  db: TaskyardDb,
  projectId: string,
  opts?: { pendingOnly?: boolean },
): TaskDecision[] {
  const project = getProjectById(db, projectId);
  if (!project) throw new TaskError(`Project not found: ${projectId}`);

  const conditions = [eq(taskDecisions.projectId, projectId), eq(tasks.status, 'completed')];
  if (opts?.pendingOnly) conditions.push(isNull(taskDecisions.exportedAt));

  const rows = db
    .select({
      decision: taskDecisions,
      taskShortId: tasks.shortId,
    })
    .from(taskDecisions)
    .innerJoin(tasks, eq(taskDecisions.taskId, tasks.id))
    .where(and(...conditions))
    .orderBy(asc(taskDecisions.createdAt))
    .all();

  return rows.map((row) => formatDecision(row.decision, row.taskShortId));
}

export function listPendingDecisions(db: TaskyardDb, projectId: string): TaskDecision[] {
  return listProjectDecisions(db, projectId, { pendingOnly: true });
}

export function markDecisionsExported(db: TaskyardDb, projectId: string, ids: string[]) {
  const unique = [...new Set(ids.map((id) => id.trim()).filter(Boolean))];
  if (unique.length === 0) return [];
  const now = new Date();
  db.update(taskDecisions)
    .set({ exportedAt: now })
    .where(and(eq(taskDecisions.projectId, projectId), inArray(taskDecisions.shortId, unique)))
    .run();
  return listPendingDecisions(db, projectId);
}
