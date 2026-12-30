import { readFileSync } from 'node:fs';
import { commentForm, cachedImage } from './comment-images.js';
import type {
  AddTaskCommentRequest,
  CreateTaskRequest,
  Task,
  TaskActivity,
  TaskDecision,
  TaskDetail,
  TaskStatus,
  ThreadDetail,
  UpdateTaskDecisionRequest,
  UpdateTaskRequest,
} from '@taskyard/protocol';
import { announceUpdatedInstructions, writeAgentsInstructions } from './agents-file.js';
import { readCliToken } from './credentials.js';
import { syncDecisionsFile } from './decisions-file.js';
import { decisionsFilePath, readProjectFile, resolveProjectContext, writeProjectFile } from './project-file.js';

export type { Task, TaskActivity, TaskDetail, TaskStatus };

export const TASK_STATUSES: TaskStatus[] = [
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

export type ListTasksResponse = { tasks: Task[] };
export type GetTaskResponse = { task: TaskDetail };
export type CreateTaskResponse = { task: Task };
export type UpdateTaskResponse = { task: Task };
export type AddCommentResponse = { activity: TaskActivity };
export type GetThreadResponse = { thread: ThreadDetail };

export const DEFAULT_SERVER_URL = 'https://taskyard.app';

export type ShowThreadResult = {
  thread_id: string;
  project_id: string | null;
  project_name: string | null;
  task_id: string | null;
  idea_id: string | null;
  task: Task | null;
  status: string;
  workspace: string | null;
};

export type ApiErrorBody = {
  error: string;
  code?: string;
  hint?: string;
};

export class TaskCliError extends Error {
  readonly status: number;
  readonly body: ApiErrorBody;

  constructor(status: number, body: ApiErrorBody) {
    super(body.error);
    this.name = 'TaskCliError';
    this.status = status;
    this.body = body;
  }
}

export function getServerUrl(): string {
  return resolveProjectContext().serverUrl;
}

export function requireProjectId(explicit?: string): string {
  const projectId = resolveProjectContext(explicit).projectId;
  if (!projectId) {
    throw new TaskCliError(1, {
      error: 'project_id is required',
      hint: 'Run from a project that contains .taskyard/project.json, pass --project <id>, or set TASKYARD_PROJECT_ID.',
    });
  }
  return projectId;
}

function joinUrl(base: string, path: string): string {
  return `${base.replace(/\/$/, '')}${path.startsWith('/') ? path : `/${path}`}`;
}

async function parseJsonBody(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text) return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return { error: text || res.statusText || 'Request failed' };
  }
}

export async function apiFetch<T>(path: string, init?: RequestInit, serverUrl = getServerUrl(), useSession = true): Promise<T> {
  return await parseJsonBody(await apiResponse(path, init, serverUrl, useSession)) as T;
}

async function apiResponse(path: string, init?: RequestInit, serverUrl = getServerUrl(), useSession = true) {
  const url = joinUrl(serverUrl, path);
  const token = useSession
    ? process.env.TASKYARD_SESSION_TOKEN || (!process.env.TASKYARD_THREAD_ID ? readCliToken(serverUrl) : undefined)
    : undefined;
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      headers: {
        Accept: 'application/json',
        ...(init?.body && !(init.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(useSession && process.env.TASKYARD_PERSON_ID
          ? { 'x-taskyard-person-id': process.env.TASKYARD_PERSON_ID }
          : {}),
        ...init?.headers,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new TaskCliError(0, { error: `Failed to reach Taskyard server at ${url}: ${message}` });
  }

  if (!res.ok && res.status !== 304) {
    const body = await parseJsonBody(res);
    let errorBody: ApiErrorBody;
    if (typeof body === 'object' && body !== null && 'error' in body) {
      const raw = String((body as ApiErrorBody).error);
      const looksLikeHtml = raw.startsWith('<!DOCTYPE') || raw.startsWith('<html');
      errorBody = looksLikeHtml
        ? { error: `HTTP ${res.status}: ${res.statusText || 'Request failed'} (${path})` }
        : (body as ApiErrorBody);
    } else {
      errorBody = { error: `HTTP ${res.status}: ${res.statusText || 'Request failed'}`.trim() };
    }
    if (useSession && res.status === 401 && !process.env.TASKYARD_THREAD_ID && !errorBody.hint) {
      errorBody.hint = 'Run taskyard login to sign in to this Taskyard server.';
    }
    throw new TaskCliError(res.status, errorBody);
  }

  return res;
}

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new TaskCliError(1, {
      error: `Missing required environment variable: ${name}`,
      hint: `Set ${name} or pass an explicit id argument.`,
    });
  }
  return value;
}

export function assertTaskStatus(status: string): TaskStatus {
  if (!TASK_STATUSES.includes(status as TaskStatus)) {
    throw new TaskCliError(1, {
      error: `Invalid status: ${status}`,
      hint: `Expected one of: ${TASK_STATUSES.join(', ')}`,
    });
  }
  return status as TaskStatus;
}

export function writeOutput(data: unknown, pretty: boolean): void {
  if (pretty) {
    process.stdout.write(formatPretty(data) + '\n');
    return;
  }
  process.stdout.write(`${JSON.stringify(data)}\n`);
}

export function writeError(err: unknown): void {
  const payload =
    err instanceof TaskCliError
      ? { error: err.body.error, status: err.status, code: err.body.code, hint: err.body.hint }
      : { error: err instanceof Error ? err.message : String(err) };
  process.stderr.write(`${JSON.stringify(payload)}\n`);
  process.exitCode = 1;
}

function formatPretty(data: unknown): string {
  if (!data || typeof data !== 'object') return String(data);

  if ('tasks' in data && Array.isArray((data as ListTasksResponse).tasks)) {
    const { tasks } = data as ListTasksResponse;
    if (tasks.length === 0) return 'No tasks.';
    return tasks
      .map((t) => `${t.short_id}\t${t.status.padEnd(12)}\t${t.blocked ? 'blocked\t' : ''}${t.title}`)
      .join('\n');
  }

  if ('task' in data) {
    const task = (data as { task: TaskDetail | null }).task;
    if (!task) return 'No claimable task.';
    const lines = [
      `${task.short_id} — ${task.title}`,
      `id: ${task.id}`,
      `status: ${task.status}${task.blocked ? ' (blocked)' : ''}`,
      `project: ${task.project_id}`,
    ];
    if (task.task_type) lines.push(`type: ${task.task_type}`);
    if (task.priority) lines.push(`priority: ${task.priority}`);
    if (task.category) lines.push(`category: ${task.category}`);
    if (task.parent_short_id) lines.push(`parent: ${task.parent_short_id}`);
    if (task.assignee) lines.push(`assignee: ${task.assignee}`);
    if (task.description) {
      lines.push('', task.description);
    }
    if ('activity' in task && Array.isArray(task.activity) && task.activity.length > 0) {
      lines.push('', 'Activity:');
      for (const item of task.activity) {
        if (item.type === 'comment') {
          lines.push(`  [${item.created_at}] ${item.actor}: ${item.text}`);
          for (const image of item.images ?? []) lines.push(`    taskyard image get ${image.id}`);
        } else if (item.type === 'question_set') {
          lines.push(`  [${item.created_at}] ${item.actor}: #${item.request_id} ${item.title}`);
          for (const [i, q] of item.questions.entries()) lines.push(`    ${q.title} — ${item.answers?.[i]?.text ?? 'Open'}`);
        } else if (item.type === 'status_change') {
          lines.push(`  [${item.created_at}] ${item.actor}: ${item.from} → ${item.to}`);
        } else {
          lines.push(`  [${item.created_at}] ${item.actor}: ${item.summary}`);
        }
      }
    }
    if ('children' in task && Array.isArray(task.children) && task.children.length > 0) {
      lines.push('', 'Children:');
      for (const child of task.children) {
        lines.push(`  ${child.short_id}\t${child.status}\t${child.title}`);
      }
    }
    if ('blocked_by' in task && Array.isArray(task.blocked_by) && task.blocked_by.length > 0) {
      lines.push('', 'Blocked by:');
      for (const dep of task.blocked_by) {
        lines.push(`  ${dep.short_id}\t${dep.status}\t${dep.title}`);
      }
    }
    if ('decisions' in task && Array.isArray(task.decisions) && task.decisions.length > 0) {
      lines.push('', 'Decisions:');
      for (const decision of task.decisions) {
        lines.push(`  ${decision.id} [${decision.status}] ${decision.choice}`);
      }
    }
    return lines.join('\n');
  }

  if ('thread_id' in data) {
    const t = data as ShowThreadResult;
    const lines = [
      `Thread: ${t.thread_id}`,
      `Project: ${t.project_name ?? t.project_id}`,
      `Status: ${t.status}`,
    ];
    if (t.workspace) lines.push(`Workspace: ${t.workspace}`);
    if (t.task_id) {
      lines.push(`Primary task: ${t.task_id}`);
      if (t.task) {
        lines.push(`  ${t.task.short_id} ${t.task.title} (${t.task.status})`);
      }
    } else {
      lines.push('Primary task: (none)');
    }
    return lines.join('\n');
  }

  if ('activity' in data) {
    const { activity } = data as AddCommentResponse;
    if (activity.type === 'question_set') return JSON.stringify(activity, null, 2);
    if (activity.type === 'comment') {
      return [`[${activity.created_at}] ${activity.actor}: ${activity.text}`, ...(activity.images ?? []).map(image => `taskyard image get ${image.id}`)].join('\n');
    }
    if (activity.type === 'status_change') {
      return `[${activity.created_at}] ${activity.actor}: ${activity.from} → ${activity.to}`;
    }
    return `[${activity.created_at}] ${activity.actor}: ${activity.summary}`;
  }

  return JSON.stringify(data, null, 2);
}

export async function cmdAsk(id: string, path: string): Promise<void> {
  const input = JSON.parse(readFileSync(path, 'utf8'));
  const data = await apiFetch<AddCommentResponse>(`/api/tasks/${encodeURIComponent(id)}/questions`, {
    method: 'POST',
    body: JSON.stringify({ title: input?.title, questions: input?.questions, thread_id: process.env.TASKYARD_THREAD_ID }),
  });
  writeOutput(data, false);
}

export async function cmdGet(id: string | undefined, pretty: boolean, requestId?: string): Promise<void> {
  const taskId = id ?? requireEnv('TASKYARD_TASK_ID');
  if (requestId) {
    const path = `/api/tasks/${encodeURIComponent(taskId)}/questions?request_id=${encodeURIComponent(requestId)}`;
    return writeOutput(await apiFetch<AddCommentResponse>(path), pretty);
  }
  const data = await apiFetch<GetTaskResponse>(`/api/tasks/${encodeURIComponent(taskId)}`);
  writeOutput(data, pretty);
}

export async function cmdList(
  opts: { project?: string; status?: string; parent?: string },
  pretty: boolean,
): Promise<void> {
  const params = new URLSearchParams();
  const project = requireProjectId(opts.project);
  if (project) params.set('project_id', project);
  if (opts.status) params.set('status', assertTaskStatus(opts.status));
  if (opts.parent) params.set('parent_id', opts.parent);

  const qs = params.toString();
  const data = await apiFetch<ListTasksResponse>(`/api/tasks${qs ? `?${qs}` : ''}`);
  writeOutput(data, pretty);
}

type TaskLabelOptions = {
  type?: CreateTaskRequest['task_type'];
  priority?: CreateTaskRequest['priority'];
  category?: CreateTaskRequest['category'];
};

export async function cmdCreate(
  opts: {
    title: string;
    status?: TaskStatus;
    parent?: string;
    project?: string;
    description?: string;
    user?: boolean;
  } & TaskLabelOptions,
  pretty: boolean,
): Promise<void> {
  const projectId = requireProjectId(opts.project);

  const body: CreateTaskRequest = {
    title: opts.title,
    status: opts.status,
    project_id: projectId,
    task_type: opts.type,
    priority: opts.priority,
    category: opts.category,
    as_user: opts.user || undefined,
  };
  if (opts.parent) body.parent_id = opts.parent;
  if (opts.description) body.description = opts.description;

  const data = await apiFetch<CreateTaskResponse>('/api/tasks', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  writeOutput(data, pretty);
}

export function claimerFromEnv(explicit?: string): string {
  const value = explicit?.trim() || process.env.TASKYARD_ACTOR?.trim() || process.env.TASKYARD_THREAD_ID?.trim();
  if (!value) {
    throw new TaskCliError(1, {
      error: 'assignee is required',
      hint: 'Pass --as <name> or set TASKYARD_ACTOR.',
    });
  }
  return value;
}

export async function cmdStatus(
  id: string,
  status: string,
  pretty: boolean,
  reason?: string,
  asUser?: boolean,
): Promise<void> {
  const next = assertTaskStatus(status);
  const body: UpdateTaskRequest = { status: next, as_user: asUser || undefined };
  if (reason?.trim()) body.wait_reason = reason.trim();
  const data = await apiFetch<UpdateTaskResponse>(`/api/tasks/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
  writeOutput(data, pretty);
}

export async function cmdUpdate(
  id: string,
  opts: { title?: string; description?: string; assignee?: string; user?: boolean } & TaskLabelOptions,
  pretty: boolean,
): Promise<void> {
  const body: UpdateTaskRequest = {};
  if (opts.title !== undefined) body.title = opts.title;
  if (opts.description !== undefined) body.description = opts.description;
  if (opts.assignee !== undefined) body.assignee = opts.assignee;
  if (opts.type !== undefined) body.task_type = opts.type;
  if (opts.priority !== undefined) body.priority = opts.priority;
  if (opts.category !== undefined) body.category = opts.category;
  if (!Object.keys(body).length) {
    throw new TaskCliError(1, {
      error: 'Nothing to update',
      hint: 'Pass --title, --description, --assignee, --type, --priority, --category, or --clear-category.',
    });
  }
  const data = await apiFetch<UpdateTaskResponse>(`/api/tasks/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ ...body, as_user: opts.user || undefined }),
  });
  writeOutput(data, pretty);
}

export async function cmdClaim(id: string, asName: string | undefined, pretty: boolean, asUser?: boolean): Promise<void> {
  const data = await apiFetch<GetTaskResponse>(`/api/tasks/${encodeURIComponent(id)}/claim`, {
    method: 'POST',
    body: JSON.stringify({ assignee: claimerFromEnv(asName), as_user: asUser || undefined }),
  });
  writeOutput(data, pretty);
}

export async function cmdNext(project: string | undefined, pretty: boolean): Promise<void> {
  const projectId = requireProjectId(project);
  const data = await apiFetch<{ task: TaskDetail | null }>(
    `/api/tasks/next?project_id=${encodeURIComponent(projectId)}`,
  );
  writeOutput(data, pretty);
}

export async function cmdDepend(id: string, dependsOn: string, pretty: boolean): Promise<void> {
  const data = await apiFetch<GetTaskResponse>(
    `/api/tasks/${encodeURIComponent(id)}/dependencies`,
    {
      method: 'POST',
      body: JSON.stringify({ depends_on: dependsOn }),
    },
  );
  writeOutput(data, pretty);
}

function decisionPath(task: string, asUser?: boolean, id?: string): string {
  const query = new URLSearchParams();
  if (id !== undefined) query.set('decision_id', id);
  if (asUser) query.set('as_user', 'true');
  const suffix = query.size ? `?${query}` : '';
  return `/api/tasks/${encodeURIComponent(task)}/decisions${suffix}`;
}

export async function cmdDecisionAdd(
  opts: { task: string; choice: string; why?: string; rejected?: boolean; user?: boolean },
  pretty: boolean,
): Promise<void> {
  const data = await apiFetch<{ decision: TaskDecision }>(
    decisionPath(opts.task, opts.user),
    {
      method: 'POST',
      body: JSON.stringify({
        choice: opts.choice,
        ...(opts.why?.trim() ? { why: opts.why.trim() } : {}),
        status: opts.rejected ? 'rejected' : 'accepted',
      }),
    },
  );
  writeOutput(data, pretty);
}

export async function cmdDecisionDelete(id: string, task: string, pretty: boolean, asUser?: boolean): Promise<void> {
  const data = await apiFetch<GetTaskResponse>(
    decisionPath(task, asUser, id),
    { method: 'DELETE' },
  );
  writeOutput(data, pretty);
}

export async function cmdDecisionEdit(
  id: string,
  task: string,
  changes: UpdateTaskDecisionRequest,
  pretty: boolean,
  asUser?: boolean,
): Promise<void> {
  const { choice, why } = changes;
  if (choice === undefined && why === undefined) {
    throw new TaskCliError(1, { error: 'Pass --choice or --why to edit the decision' });
  }
  const data = await apiFetch<{ decision: TaskDecision }>(
    decisionPath(task, asUser, id),
    { method: 'PATCH', body: JSON.stringify({ choice, why }) },
  );
  writeOutput(data, pretty);
}

function fetchProjectDecisions(projectId: string, serverUrl?: string) {
  return apiFetch<{ decisions: TaskDecision[] }>(
    `/api/decisions?project_id=${encodeURIComponent(projectId)}`,
    undefined,
    serverUrl,
  );
}

export async function cmdDecisionList(project: string | undefined, pretty: boolean): Promise<void> {
  const data = await fetchProjectDecisions(requireProjectId(project));
  if (!pretty) {
    writeOutput(data, false);
    return;
  }
  if (data.decisions.length === 0) {
    process.stdout.write('No decisions from completed tasks.\n');
    return;
  }
  const rows = data.decisions.map((decision) => {
    const summary = `${decision.id}\t${decision.task_short_id}\t${decision.status}\t${decision.choice}`;
    return decision.why ? `${summary}\n  ${decision.why}` : summary;
  });
  process.stdout.write(`${rows.join('\n')}\n`);
}

async function syncDecisionFile(opts: {
  workspace: string;
  projectId: string;
  serverUrl: string;
}): Promise<string[]> {
  const data = await fetchProjectDecisions(opts.projectId, opts.serverUrl);
  if (data.decisions.length === 0) return [];

  const recorded = syncDecisionsFile(opts.workspace, data.decisions);
  if (recorded.length === 0) return [];
  await apiFetch(
    '/api/decisions/exported',
    {
      method: 'POST',
      body: JSON.stringify({ project_id: opts.projectId, ids: recorded }),
    },
    opts.serverUrl,
  );
  return recorded;
}

export async function flushPendingDecisions(): Promise<string[]> {
  const { projectId, serverUrl, workspace } = resolveProjectContext();
  if (!workspace || !projectId) return [];
  return syncDecisionFile({ workspace, projectId, serverUrl });
}

export async function cmdExportDecisions(pretty: boolean): Promise<void> {
  const { projectId, workspace } = resolveProjectContext();
  if (!workspace || !projectId) {
    throw new TaskCliError(1, {
      error: 'No project workspace found',
      hint: 'Run inside a project with .taskyard/project.json, or set TASKYARD_WORKSPACE and TASKYARD_PROJECT_ID.',
    });
  }
  const ids = await flushPendingDecisions();
  writeOutput({ exported: ids }, pretty);
}

export async function cmdLink(
  opts: { project: string; dir?: string; server?: string },
  pretty: boolean,
): Promise<void> {
  const dir = opts.dir ?? process.cwd();
  const target = writeProjectFile(
    dir,
    { project_id: opts.project, server_url: opts.server ?? DEFAULT_SERVER_URL },
    { overwrite: true },
  );
  writeOutput({ project_file: target, project_id: opts.project }, pretty);
}

export async function cmdSetup(
  opts: { project?: string; dir?: string; server?: string },
  pretty: boolean,
): Promise<void> {
  const dir = opts.dir ?? process.cwd();
  const existing = readProjectFile(dir);
  const projectId = opts.project?.trim() || existing?.project_id || process.env.TASKYARD_PROJECT_ID?.trim();
  if (!projectId) {
    throw new TaskCliError(1, {
      error: 'project_id is required',
      hint: 'Pass --project <id> from the Taskyard project, or run setup in a checkout that already has .taskyard/project.json.',
    });
  }
  const serverUrl =
    opts.server?.trim() || existing?.server_url || process.env.TASKYARD_SERVER_URL?.trim() || DEFAULT_SERVER_URL;
  const projectFile = writeProjectFile(
    dir,
    { project_id: projectId, server_url: serverUrl },
    { overwrite: Boolean(opts.project || opts.server) },
  );
  const synced = await syncDecisionFile({ workspace: dir, projectId, serverUrl });
  const agentsFile = writeAgentsInstructions(dir);
  if (agentsFile.updated) announceUpdatedInstructions(agentsFile.file);
  writeOutput(
    {
      project_file: projectFile,
      decisions_file: decisionsFilePath(dir),
      agents_file: agentsFile.file,
      project_id: projectId,
      synced,
    },
    pretty,
  );
}

export async function cmdSync(opts: { dir?: string; server?: string }, pretty: boolean): Promise<void> {
  const start = opts.dir ?? process.cwd();
  const direct = readProjectFile(start);
  const context = direct
    ? { workspace: start, file: direct }
    : (() => {
        const resolved = resolveProjectContext();
        if (!resolved.workspace || !resolved.projectId) return null;
        const file = readProjectFile(resolved.workspace);
        return file ? { workspace: resolved.workspace, file } : null;
      })();
  if (!context) {
    throw new TaskCliError(1, {
      error: 'No .taskyard/project.json found',
      hint: 'Run taskyard setup --project <id> in the project checkout.',
    });
  }
  const serverUrl = opts.server?.trim() || context.file.server_url || 'http://127.0.0.1:3000';
  const synced = await syncDecisionFile({
    workspace: context.workspace,
    projectId: context.file.project_id,
    serverUrl,
  });
  writeOutput({ decisions_file: decisionsFilePath(context.workspace), synced }, pretty);
}

export async function cmdImageGet(id: string) {
  const { serverUrl, workspace, projectId } = resolveProjectContext();
  if (!workspace || !projectId) throw new Error('Run inside a Taskyard project.');
  const account = process.env.TASKYARD_PERSON_ID || process.env.TASKYARD_SESSION_TOKEN || readCliToken(serverUrl) || '';
  const file = await cachedImage(workspace, [serverUrl, projectId, account], id, headers =>
    apiResponse(`/api/images/${encodeURIComponent(id)}?project_id=${encodeURIComponent(projectId)}`, { headers }));
  process.stdout.write(file + '\n');
}

export async function cmdComment(id: string, text: string, pretty: boolean, asUser = false, files: string[] = []): Promise<void> {
  if (!text.trim() && !files.length) throw new Error('Provide comment text or --image <path>.');
  const body: AddTaskCommentRequest = { text };
  if (asUser) body.as_user = true;
  const data = await apiFetch<AddCommentResponse>(
    `/api/tasks/${encodeURIComponent(id)}/comments`,
    {
      method: 'POST',
      body: files.length ? commentForm(files, body) : JSON.stringify(body),
    },
  );
  writeOutput(data, pretty);
}

export async function cmdShowThread(pretty: boolean): Promise<void> {
  const threadId = requireEnv('TASKYARD_THREAD_ID');
  const { thread } = await apiFetch<GetThreadResponse>(
    `/api/threads/${encodeURIComponent(threadId)}`,
  );

  const taskId = thread.task_id ?? null;
  let task: Task | null = null;
  if (taskId) {
    try {
      const taskRes = await apiFetch<GetTaskResponse>(
        `/api/tasks/${encodeURIComponent(taskId)}`,
      );
      task = taskRes.task;
    } catch {
      task = null;
    }
  }

  const result: ShowThreadResult = {
    thread_id: thread.id,
    project_id: thread.project_id,
    project_name: thread.project_name ?? null,
    task_id: taskId,
    idea_id: thread.idea_id,
    task,
    status: thread.status,
    workspace: thread.worktree_path,
  };
  writeOutput(result, pretty);
}

export async function runTaskCommand(
  action: () => Promise<void>,
): Promise<void> {
  try {
    await action();
    await flushPendingDecisions();
  } catch (err) {
    writeError(err);
    process.exitCode = 1;
  }
}
