import { getDb, getTicket, updateTicket } from '@taskyard/core';
import { jsonError, jsonOk } from '@/lib/api-response';
import { requireSignedInSession } from '@/lib/people-api';
import { ticketErrorResponse } from '@/lib/tickets-api';

type Params = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Params) {
  const session = requireSignedInSession(req);
  if (!session.ok) return session.response;
  try {
    return jsonOk({ ticket: getTicket(getDb(), session.person.id, (await params).id) });
  } catch (err) {
    return ticketErrorResponse(err);
  }
}

export async function PATCH(req: Request, { params }: Params) {
  const session = requireSignedInSession(req);
  if (!session.ok) return session.response;
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) return jsonError('Invalid ticket update.');
  try {
    return jsonOk({ ticket: updateTicket(getDb(), session.person.id, (await params).id, body) });
  } catch (err) {
    return ticketErrorResponse(err);
  }
}
