import type { AddTaskDecisionRequest, UpdateTaskDecisionRequest } from '@taskyard/protocol';
import { addTaskDecision, getDb, getTaskProjectId, removeTaskDecision, updateTaskDecision } from '@taskyard/core';
import { jsonError, jsonOk } from '@/lib/api-response';
import { requireFullSession, taskActivityActor } from '@/lib/people-api';
import { taskErrorResponse } from '@/lib/task-error';

type Params = { params: Promise<{ id: string }> };

export async function POST(req: Request, { params }: Params) {
  const gate = requireFullSession(req);
  if (!gate.ok) return gate.response;

  const { id } = await params;
  let body: AddTaskDecisionRequest;
  try {
    body = (await req.json()) as AddTaskDecisionRequest;
  } catch {
    return jsonError('Invalid JSON');
  }

  if (!body.choice?.trim()) {
    return jsonError('choice is required');
  }

  const db = getDb();
  const projectId = getTaskProjectId(db, id);
  if (!projectId || !gate.projectIds.includes(projectId)) return jsonError('Task not found', 404);
  try {
    const asUser = new URL(req.url).searchParams.get('as_user') === 'true';
    const actor = taskActivityActor(gate, asUser);
    const decision = addTaskDecision(db, id, { ...body, actor });
    if (!decision) return jsonError('Task not found', 404);
    return jsonOk({ decision }, 201);
  } catch (err) {
    return taskErrorResponse(err, 'Failed to add decision');
  }
}

export async function DELETE(req: Request, { params }: Params) {
  const gate = requireFullSession(req);
  if (!gate.ok) return gate.response;

  const { id } = await params;
  const { searchParams } = new URL(req.url);
  const decisionId = searchParams.get('decision_id');
  if (!decisionId?.trim()) return jsonError('decision_id is required');

  const db = getDb();
  const projectId = getTaskProjectId(db, id);
  if (!projectId || !gate.projectIds.includes(projectId)) return jsonError('Task not found', 404);
  try {
    const actor = taskActivityActor(gate, searchParams.get('as_user') === 'true');
    const task = removeTaskDecision(db, id, decisionId, actor);
    if (!task) return jsonError('Task not found', 404);
    return jsonOk({ task });
  } catch (err) {
    return taskErrorResponse(err, 'Failed to remove decision');
  }
}

export async function PATCH(req: Request, { params }: Params) {
  const gate = requireFullSession(req);
  if (!gate.ok) return gate.response;

  const { id } = await params;
  const { searchParams } = new URL(req.url);
  const decisionId = searchParams.get('decision_id');
  if (!decisionId?.trim()) return jsonError('decision_id is required');

  let body: UpdateTaskDecisionRequest;
  try {
    body = (await req.json()) as UpdateTaskDecisionRequest;
  } catch {
    return jsonError('Invalid JSON');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return jsonError('Expected a JSON object');
  const { choice, why } = body;
  if (choice !== undefined && typeof choice !== 'string') return jsonError('choice must be a string');
  if (why !== undefined && typeof why !== 'string') return jsonError('why must be a string');

  const db = getDb();
  const projectId = getTaskProjectId(db, id);
  if (!projectId || !gate.projectIds.includes(projectId)) return jsonError('Task not found', 404);
  try {
    const actor = taskActivityActor(gate, searchParams.get('as_user') === 'true');
    const decision = updateTaskDecision(db, id, decisionId, { choice, why }, actor);
    if (!decision) return jsonError('Task not found', 404);
    return jsonOk({ decision });
  } catch (err) {
    return taskErrorResponse(err, 'Failed to edit decision');
  }
}
