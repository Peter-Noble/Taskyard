import { createHash } from 'node:crypto';
import { getCommentImage, getDb } from '@taskyard/core';
import { requireFullSession } from '@/lib/people-api';
import { jsonError } from '@/lib/api-response';

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = requireFullSession(req);
  if (!gate.ok) return gate.response;
  const { id } = await params;
  const url = new URL(req.url);
  const row = getCommentImage(getDb(), id, gate.projectIds, url.searchParams.has('thumbnail'));
  const project = url.searchParams.get('project_id');
  if (!row || (project && row.projectId !== project)) return jsonError('Image not found', 404);
  const etag = '"' + createHash('sha256').update(row.data).digest('hex') + '"';
  const headers = {
    'Content-Type': 'image/webp',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, no-cache',
    ETag: etag,
  };
  if (req.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers });
  return new Response(new Uint8Array(row.data), { headers });
}
