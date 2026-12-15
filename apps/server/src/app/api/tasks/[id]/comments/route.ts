import type { AddTaskCommentRequest } from '@taskyard/protocol';
import { addTaskComment, getDb, getTaskProjectId, TaskError } from '@taskyard/core';
import { jsonError, jsonOk } from '@/lib/api-response';
import { requireFullSession, sessionActor } from '@/lib/people-api';

type Params = { params: Promise<{ id: string }> };

export async function POST(req: Request, { params }: Params) {
  const gate = requireFullSession(req);
  if (!gate.ok) return gate.response;

  const { id } = await params;
  let body: AddTaskCommentRequest;
  try {
    body = (await req.json()) as AddTaskCommentRequest;
  } catch {
    return jsonError('Invalid JSON');
  }

  if (typeof body.text !== 'string' || !body.text.trim()) {
    return jsonError('text is required');
  }

  const db = getDb();
  const projectId = getTaskProjectId(db, id);
  if (!projectId || !gate.projectIds.includes(projectId)) return jsonError('Task not found', 404);
  try {
    const name = sessionActor(gate);
    const actor = gate.kind === 'cli' && body.as_user !== true ? `${name}'s agent` : name;
    const activity = addTaskComment(db, id, { text: body.text, actor });
    if (!activity) return jsonError('Task not found', 404);
    return jsonOk({ activity }, 201);
  } catch (err) {
    if (err instanceof TaskError) {
      return jsonError(err.message, 400, { code: 'TASK_ERROR' });
    }
    return jsonError(err instanceof Error ? err.message : 'Failed to add comment', 500);
  }
}
