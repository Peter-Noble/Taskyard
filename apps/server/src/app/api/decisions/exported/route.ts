import type { MarkDecisionsExportedRequest } from '@taskyard/protocol';
import { getDb, markDecisionsExported } from '@taskyard/core';
import { jsonError, jsonOk } from '@/lib/api-response';
import { requireFullSession } from '@/lib/people-api';
import { taskErrorResponse } from '@/lib/task-error';

export async function POST(req: Request) {
  const gate = requireFullSession(req);
  if (!gate.ok) return gate.response;

  let body: MarkDecisionsExportedRequest;
  try {
    body = (await req.json()) as MarkDecisionsExportedRequest;
  } catch {
    return jsonError('Invalid JSON');
  }

  if (!body.project_id || !Array.isArray(body.ids)) {
    return jsonError('project_id and ids are required');
  }
  if (!gate.projectIds.includes(body.project_id)) return jsonError('Project not found', 404);

  const db = getDb();
  try {
    const pending = markDecisionsExported(db, body.project_id, body.ids);
    return jsonOk({ pending });
  } catch (err) {
    return taskErrorResponse(err, 'Failed to mark decisions exported');
  }
}
