import { createTaskFromTicket, getDb } from '@taskyard/core';
import { jsonOk } from '@/lib/api-response';
import { requireSignedInSession } from '@/lib/people-api';
import { ticketErrorResponse } from '@/lib/tickets-api';

type Params = { params: Promise<{ id: string }> };

export async function POST(req: Request, { params }: Params) {
  const session = requireSignedInSession(req);
  if (!session.ok) return session.response;
  try {
    return jsonOk({ ticket: createTaskFromTicket(getDb(), session.person, (await params).id) }, 201);
  } catch (err) {
    return ticketErrorResponse(err);
  }
}
