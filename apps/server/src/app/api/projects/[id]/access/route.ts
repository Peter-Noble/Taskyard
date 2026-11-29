import { getDb, getProjectRole, listProjectAccess, setProjectAccess } from '@taskyard/core';
import { jsonError, jsonOk } from '@/lib/api-response';
import { peopleErrorResponse, requireFullSession } from '@/lib/people-api';

type Params = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Params) {
  const session = requireFullSession(req);
  if (!session.ok) return session.response;
  const { id } = await params;
  const db = getDb();
  if (getProjectRole(db, session.person.id, id) !== 'owner') return jsonError('Project not found.', 404);
  return jsonOk({ access: listProjectAccess(db, id) });
}

export async function PUT(req: Request, { params }: Params) {
  const session = requireFullSession(req);
  if (!session.ok) return session.response;
  const { id } = await params;
  const db = getDb();
  if (getProjectRole(db, session.person.id, id) !== 'owner') return jsonError('Project not found.', 404);

  const body = await req.json().catch(() => null);
  if (typeof body?.username !== 'string' || ![null, 'member', 'guest'].includes(body.role)) {
    return jsonError('A username and a Guest or Member role are required. Use a null role to revoke access.');
  }
  try {
    const changed = setProjectAccess(db, id, body.username, body.role);
    if (!changed) return jsonError('No account with that username.', 404);
    return jsonOk({ access: listProjectAccess(db, id) });
  } catch (err) {
    return peopleErrorResponse(err, 'Could not update project access.');
  }
}
