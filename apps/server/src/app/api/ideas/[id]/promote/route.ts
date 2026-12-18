import type { PromoteIdeaRequest } from '@taskyard/protocol';
import { getDb, promoteIdea } from '@taskyard/core';
import { jsonError, jsonOk } from '@/lib/api-response';
import { ideaErrorResponse } from '@/lib/ideas-api';
import { activityActor, requireFullSession } from '@/lib/people-api';

type Params = { params: Promise<{ id: string }> };

export async function POST(req: Request, { params }: Params) {
  const gate = requireFullSession(req);
  if (!gate.ok) return gate.response;
  let body: PromoteIdeaRequest;
  try {
    body = (await req.json()) as PromoteIdeaRequest;
  } catch {
    return jsonError('Invalid JSON');
  }
  try {
    const result = promoteIdea(
      getDb(),
      (await params).id,
      gate.person.id,
      { ...body, actor: activityActor(gate, body.as_user === true) },
    );
    return jsonOk(result);
  } catch (err) {
    return ideaErrorResponse(err, 'Failed to promote idea');
  }
}
