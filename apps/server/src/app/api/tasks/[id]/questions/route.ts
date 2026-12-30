import { answerTaskQuestions, askTaskQuestions, getDb, getTaskProjectId, getTaskQuestions, TaskError } from '@taskyard/core';
import { jsonError, jsonOk } from '@/lib/api-response';
import { readAnswerForm } from '@/lib/comment-images';
import { requireFullSession, activityActor } from '@/lib/people-api';

type Params = { params: Promise<{ id: string }> };

async function questions(req: Request, { params }: Params) {
  const gate = requireFullSession(req);
  if (!gate.ok) return gate.response;
  const { id } = await params;
  const db = getDb();
  const projectId = getTaskProjectId(db, id);
  if (!projectId || !gate.projectIds.includes(projectId)) return jsonError('Task not found', 404);
  const requestId = new URL(req.url).searchParams.get('request_id');
  try {
    if (req.method === 'GET') {
      if (!requestId) return jsonError('request_id is required');
      return jsonOk({ activity: getTaskQuestions(db, id, requestId) });
    }
    const actor = activityActor(gate);
    if (requestId !== null) {
      const { answers, uploads } = await readAnswerForm(req);
      return jsonOk({ activity: answerTaskQuestions(db, id, requestId, actor, answers, uploads) });
    }
    const body = await req.json().catch(() => null);
    return jsonOk({ activity: askTaskQuestions(db, id, actor, body) }, 201);
  } catch (err) {
    if (err instanceof TaskError) return jsonError(err.message, err.statusCode);
    throw err;
  }
}

export { questions as GET, questions as POST };
