import { createTicket, getDb, listTicketProjects, listTickets } from '@taskyard/core';
import { jsonError, jsonOk } from '@/lib/api-response';
import { requireSignedInSession } from '@/lib/people-api';
import { ticketErrorResponse } from '@/lib/tickets-api';

export async function GET(req: Request) {
  const session = requireSignedInSession(req);
  if (!session.ok) return session.response;
  const db = getDb();
  const projects = listTicketProjects(db, session.person.id);
  const projectId = new URL(req.url).searchParams.get('project_id') ?? projects[0]?.id;
  try {
    const tickets = projectId ? listTickets(db, session.person.id, projectId) : [];
    return jsonOk({ projects, project_id: projectId ?? null, tickets });
  } catch (err) {
    return ticketErrorResponse(err);
  }
}

export async function POST(req: Request) {
  const session = requireSignedInSession(req);
  if (!session.ok) return session.response;
  const body = await req.json().catch(() => null);
  if (typeof body?.project_id !== 'string') return jsonError('project_id is required.');
  try {
    return jsonOk({ ticket: createTicket(getDb(), session.person, body.project_id, body) }, 201);
  } catch (err) {
    return ticketErrorResponse(err);
  }
}
