import { getDb, listTicketProjects } from '@taskyard/core';
import { cookies } from 'next/headers';
import { TicketsClient } from '@/components/tickets-client';
import { readWebGate, SESSION_COOKIE } from '@/lib/web-session';

export default async function TicketsPage({ searchParams }: {
  searchParams: Promise<{ project?: string; ticket?: string }>;
}) {
  const gate = readWebGate((await cookies()).get(SESSION_COOKIE)?.value);
  if (gate.kind !== 'app') return null;
  const projects = listTicketProjects(getDb(), gate.person.id);
  const params = await searchParams;
  const project = params.project
    ? projects.find((item) => item.id === params.project)
    : projects[0];
  return (
    <TicketsClient
      projects={projects}
      project={project}
      ticketId={typeof params.ticket === 'string' ? params.ticket : undefined}
      projectUnavailable={Boolean(params.project && !project)}
    />
  );
}
