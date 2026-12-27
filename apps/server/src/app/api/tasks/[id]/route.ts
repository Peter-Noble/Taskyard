import type { TaskStatus, UpdateTaskRequest } from '@taskyard/protocol';
import { getDb, getTaskProjectId, getTaskDetail, updateTask } from '@taskyard/core';
import { jsonError, jsonOk } from '@/lib/api-response';
import { requireFullSession, activityActor } from '@/lib/people-api';
import { taskErrorResponse } from '@/lib/task-error';

type Params = { params: Promise<{ id: string }> };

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

export async function GET(req: Request, { params }: Params) {
  const gate = requireFullSession(req);
  if (!gate.ok) return gate.response;

  const { id } = await params;
  const db = getDb();
  const projectId = getTaskProjectId(db, id);
  if (!projectId || !gate.projectIds.includes(projectId)) return jsonError('Task not found', 404);
  const task = getTaskDetail(db, id);
  if (!task) return jsonError('Task not found', 404);
  return jsonOk({ task });
}

export async function PATCH(req: Request, { params }: Params) {
  const gate = requireFullSession(req);
  if (!gate.ok) return gate.response;

  const { id } = await params;
  let body: UpdateTaskRequest;
  try {
    body = (await req.json()) as UpdateTaskRequest;
  } catch {
    return jsonError('Invalid JSON');
  }

  if (body.status && !TASK_STATUSES.includes(body.status)) {
    return jsonError(`Invalid status: ${body.status}`, 400);
  }

  const db = getDb();
  const projectId = getTaskProjectId(db, id);
  if (!projectId || !gate.projectIds.includes(projectId)) return jsonError('Task not found', 404);
  try {
    const task = updateTask(db, id, { ...body, actor: activityActor(gate, body.as_user === true) });
    if (!task) return jsonError('Task not found', 404);
    return jsonOk({ task });
  } catch (err) {
    return taskErrorResponse(err, 'Failed to update task');
  }
}
