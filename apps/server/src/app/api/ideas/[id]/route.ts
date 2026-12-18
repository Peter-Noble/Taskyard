import type { UpdateIdeaRequest } from '@taskyard/protocol';
import { getDb, getIdeaDetail, updateIdea } from '@taskyard/core';
import { jsonError, jsonOk } from '@/lib/api-response';
import { ideaErrorResponse } from '@/lib/ideas-api';
import { activityActor, requireFullSession } from '@/lib/people-api';

type Params = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Params) {
  const gate = requireFullSession(req);
  if (!gate.ok) return gate.response;
  const idea = getIdeaDetail(getDb(), (await params).id, gate.person.id);
  if (!idea) return jsonError('Idea not found.', 404);
  return jsonOk({ idea });
}

export async function PATCH(req: Request, { params }: Params) {
  const gate = requireFullSession(req);
  if (!gate.ok) return gate.response;
  let body: UpdateIdeaRequest;
  try {
    body = (await req.json()) as UpdateIdeaRequest;
  } catch {
    return jsonError('Invalid JSON');
  }
  try {
    const idea = updateIdea(
      getDb(),
      (await params).id,
      gate.person.id,
      { ...body, actor: activityActor(gate, body.as_user === true) },
    );
    return jsonOk({ idea });
  } catch (err) {
    return ideaErrorResponse(err, 'Failed to update idea');
  }
}
