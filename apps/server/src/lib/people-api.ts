import { NextResponse } from 'next/server';
import { getDb, PeopleError, personFromToken, staffProjectIds, type WebSession } from '@taskyard/core';
import { jsonError } from '@/lib/api-response';
import { sessionTokenFromRequest } from '@/lib/web-session';

export function peopleErrorResponse(err: unknown, fallback: string) {
  if (err instanceof PeopleError) return jsonError(err.message, err.statusCode);
  return jsonError(fallback, 500);
}

export function requireSignedInSession(
  req: Request,
): ({ ok: true } & WebSession) | { ok: false; response: NextResponse } {
  const token = sessionTokenFromRequest(req);
  if (!token) return { ok: false, response: jsonError('Sign in required.', 401) };
  const session = personFromToken(getDb(), token);
  if (!session) return { ok: false, response: jsonError('Sign in required.', 401) };
  if (session.mustChangePassword) {
    return { ok: false, response: jsonError('Set a new password before using Taskyard.', 403) };
  }
  return { ok: true, ...session };
}

export function requireFullSession(req: Request) {
  const gate = requireSignedInSession(req);
  if (!gate.ok) return gate;
  const projectIds = staffProjectIds(getDb(), gate.person.id);
  if (projectIds.length === 0) {
    return { ok: false as const, response: jsonError('Internal project access is required.', 403) };
  }
  return { ...gate, projectIds };
}

export function sessionActor(session: WebSession): string {
  return session.person.displayName;
}

export function taskActivityActor(session: WebSession, asUser = false): string {
  const name = sessionActor(session);
  return session.kind === 'cli' && !asUser ? `${name}'s agent` : name;
}
