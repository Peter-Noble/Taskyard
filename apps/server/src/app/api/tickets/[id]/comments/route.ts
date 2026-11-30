import { commentOnTicket, getDb } from '@taskyard/core';
import { jsonError, jsonOk } from '@/lib/api-response';
import { requireSignedInSession } from '@/lib/people-api';
import { ticketErrorResponse } from '@/lib/tickets-api';

type Params = { params: Promise<{ id: string }> };

export async function POST(req: Request, { params }: Params) {
  const session = requireSignedInSession(req);
  if (!session.ok) return session.response;
  const body = await req.json().catch(() => null);
  if (typeof body?.text !== 'string') return jsonError('Comment text is required.');
  try {
    return jsonOk({ ticket: commentOnTicket(getDb(), session.person, (await params).id, body.text) }, 201);
  } catch (err) {
    return ticketErrorResponse(err);
  }
}
