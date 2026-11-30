import type { UpdateProjectRequest } from '@taskyard/protocol';
import { getDb, getProjectRole, ProjectError, updateProject } from '@taskyard/core';
import { jsonError, jsonOk } from '@/lib/api-response';
import { requireFullSession } from '@/lib/people-api';

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, context: RouteContext) {
  const gate = requireFullSession(req);
  if (!gate.ok) return gate.response;

  const { id } = await context.params;
  const db = getDb();
  const role = getProjectRole(db, gate.person.id, id);
  if (role !== 'owner') return jsonError('Project not found', 404);
  let body: UpdateProjectRequest;
  try {
    body = (await req.json()) as UpdateProjectRequest;
  } catch {
    return jsonError('Invalid JSON');
  }

  try {
    const project = updateProject(db, id, body);
    if (!project) return jsonError('Project not found', 404);
    return jsonOk({ project: { ...project, role } });
  } catch (err) {
    if (err instanceof ProjectError) {
      return jsonError(err.message, 400, { code: 'PROJECT_ERROR' });
    }
    return jsonError(err instanceof Error ? err.message : 'Failed to update project', 500);
  }
}
