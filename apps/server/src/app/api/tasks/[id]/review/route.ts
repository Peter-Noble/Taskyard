import { readImageComment } from '@/lib/comment-images';
import { reviewTask, getDb, getTaskProjectId, TaskError } from '@taskyard/core';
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
    const status = new URL(req.url).searchParams.get('status');
    if (status !== 'merge' && status !== 'ready') return jsonError('Invalid review outcome');
    const version = req.headers.get('X-Review-Version');
    if (!version || !/^\d+$/.test(version) || !Number.isSafeInteger(Number(version))) {
      return jsonError('A review version is required');
    }
    const upload = req.headers.get('content-type')?.startsWith('multipart/form-data')
      ? await readImageComment(req) : null;
    const body = upload ?? await req.json().catch(() => null);
    if (typeof body?.text !== 'string') return jsonError('Invalid review text');
    reviewTask(db, id, Number(version), status, { text: body.text, actor: activityActor(gate) }, upload?.images);
    return jsonOk({ status });
  } catch (err) {
    if (err instanceof TaskError) {
      return jsonError(err.message, err.statusCode, { code: 'TASK_ERROR' });
    }
    throw err;
  }
}
