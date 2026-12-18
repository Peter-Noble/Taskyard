import type { AddIdeaCommentRequest } from '@taskyard/protocol';
import { addIdeaComment, getDb } from '@taskyard/core';
import { jsonError, jsonOk } from '@/lib/api-response';
import { ideaErrorResponse } from '@/lib/ideas-api';
import { activityActor, requireFullSession } from '@/lib/people-api';

type Params = { params: Promise<{ id: string }> };

export async function POST(req: Request, { params }: Params) {
  const gate = requireFullSession(req);
  if (!gate.ok) return gate.response;
  let body: AddIdeaCommentRequest;
  try {
    body = (await req.json()) as AddIdeaCommentRequest;
  } catch {
    return jsonError('Invalid JSON');
  }
  try {
    const activity = addIdeaComment(getDb(), (await params).id, gate.person.id, {
      ...body,
      actor: activityActor(gate, body.as_user === true),
    });
    return jsonOk({ activity }, 201);
  } catch (err) {
    return ideaErrorResponse(err, 'Failed to comment on idea');
  }
}
