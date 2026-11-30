import type { ReorderProjectsRequest } from '@taskyard/protocol';
import { getDb, listProjects, ProjectError, reorderProjects } from '@taskyard/core';
import { jsonError, jsonOk } from '@/lib/api-response';
import { requireFullSession } from '@/lib/people-api';

export async function POST(req: Request) {
  const gate = requireFullSession(req);
  if (!gate.ok) return gate.response;

  let body: ReorderProjectsRequest;
  try {
    body = (await req.json()) as ReorderProjectsRequest;
  } catch {
    return jsonError('Invalid JSON');
  }

  if (!Array.isArray(body.ids) || body.ids.some((id) => typeof id !== 'string' || !id.trim())) {
    return jsonError('ids must be a list of project ids');
  }

  const db = getDb();
  if (body.ids.some((id) => !gate.projectIds.includes(id))) return jsonError('Project not found', 404);
  try {
    reorderProjects(db, body.ids);
    return jsonOk({ projects: listProjects(db, { includeArchived: true, personId: gate.person.id }) });
  } catch (err) {
    if (err instanceof ProjectError) {
      return jsonError(err.message, 400, { code: 'PROJECT_ERROR' });
    }
    return jsonError(err instanceof Error ? err.message : 'Failed to reorder projects', 500);
  }
}
