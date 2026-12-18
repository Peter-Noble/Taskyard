import type { ClaimTaskRequest } from '@taskyard/protocol';
import { claimTask, getDb, getTaskProjectId } from '@taskyard/core';
import { jsonError, jsonOk } from '@/lib/api-response';
import { requireFullSession, activityActor } from '@/lib/people-api';
import { taskErrorResponse } from '@/lib/task-error';

type Params = { params: Promise<{ id: string }> };

export async function POST(req: Request, { params }: Params) {
  const gate = requireFullSession(req);
  if (!gate.ok) return gate.response;

  const { id } = await params;
  let body: ClaimTaskRequest;
  try {
    body = (await req.json()) as ClaimTaskRequest;
  } catch {
    return jsonError('Invalid JSON');
  }

  if (!body.assignee?.trim()) return jsonError('assignee is required');

  const db = getDb();
  const projectId = getTaskProjectId(db, id);
  if (!projectId || !gate.projectIds.includes(projectId)) return jsonError('Task not found', 404);
  try {
    const task = claimTask(db, id, body.assignee, activityActor(gate, body.as_user === true));
    if (!task) return jsonError('Task not found', 404);
    return jsonOk({ task });
  } catch (err) {
    return taskErrorResponse(err, 'Failed to claim task');
  }
}
