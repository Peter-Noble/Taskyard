import { IdeaError, ProjectError } from '@taskyard/core';
import { jsonError } from '@/lib/api-response';

export function ideaErrorResponse(err: unknown, fallback: string) {
  if (err instanceof IdeaError) return jsonError(err.message, err.statusCode);
  if (err instanceof ProjectError) return jsonError(err.message, 400, { code: 'PROJECT_ERROR' });
  return jsonError(err instanceof Error ? err.message : fallback, 500);
}
