import { TicketError } from '@taskyard/core';
import { jsonError } from '@/lib/api-response';

export function ticketErrorResponse(err: unknown) {
  if (err instanceof TicketError) return jsonError(err.message, err.statusCode);
  return jsonError('Could not complete the ticket request.', 500);
}
