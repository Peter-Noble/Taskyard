import { getDb, getTicket, listTicketProjects, TicketError } from '@taskyard/core';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { TicketsClient } from '@/components/tickets-client';
import { ticketsHref } from '@/lib/ticket-url';
import { readWebGate, SESSION_COOKIE } from '@/lib/web-session';

export default async function TicketsPage({ searchParams }: {
  searchParams: Promise<{ project?: string | string[]; ticket?: string | string[] }>;
}) {
  const gate = readWebGate((await cookies()).get(SESSION_COOKIE)?.value);
  if (gate.kind !== 'app') return null;
  const db = getDb();
  const projects = listTicketProjects(db, gate.person.id);
  const params = await searchParams;
  if (!params.project && projects.length > 0) {
    const ticketId = typeof params.ticket === 'string' ? params.ticket : undefined;
    let projectId = projects[0].id;
    if (ticketId) {
      try {
        projectId = getTicket(db, gate.person.id, ticketId).project_id;
      } catch (err) {
        if (!(err instanceof TicketError && err.statusCode === 404)) throw err;
      }
    }
    redirect(ticketsHref(projectId, ticketId));
  }
  return <TicketsClient projects={projects} />;
}
