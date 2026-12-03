import { getDb, getTicketStatusSummary } from '@taskyard/core';
import { jsonOk } from '@/lib/api-response';
import { requireFullSession } from '@/lib/people-api';
import { ticketErrorResponse } from '@/lib/tickets-api';

export async function GET(req: Request) {
  const session = requireFullSession(req);
  if (!session.ok) return session.response;

  try {
    return jsonOk(getTicketStatusSummary(getDb(), session.person.id));
  } catch (err) {
    return ticketErrorResponse(err);
  }
}
