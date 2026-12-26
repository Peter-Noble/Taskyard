import { readImageComment } from '@/lib/comment-images';
import { addTaskComment, getDb, getTaskProjectId, TaskError } from '@taskyard/core';
import { jsonError, jsonOk } from '@/lib/api-response';
import { requireFullSession, activityActor } from '@/lib/people-api';

type Params = { params: Promise<{ id: string }> };

export async function POST(req: Request, { params }: Params) {
  const gate = requireFullSession(req);
  if (!gate.ok) return gate.response;

  const { id } = await params;
  const db = getDb();
  const projectId = getTaskProjectId(db, id);
  if (!projectId || !gate.projectIds.includes(projectId)) return jsonError('Task not found', 404);
  try {
    const upload = req.headers.get('content-type')?.startsWith('multipart/form-data')
      ? await readImageComment(req) : null;
    const body = upload ?? await req.json().catch(() => null);
    if (typeof body?.text !== 'string' || (!upload && !body.text.trim())) return jsonError('text is required');
    const comment = { text: body.text, actor: activityActor(gate, body.as_user === true) };
    const activity = upload ? addTaskComment(db, id, comment, upload.images) : addTaskComment(db, id, comment);
    if (!activity) return jsonError('Task not found', 404);
    return jsonOk({ activity }, 201);
  } catch (err) {
    if (err instanceof TaskError) {
      return jsonError(err.message, 400, { code: 'TASK_ERROR' });
    }
    return jsonError(err instanceof Error ? err.message : 'Failed to add comment', 500);
  }
}
