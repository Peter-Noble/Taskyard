export function ticketsHref(projectId: string, ticketId?: string) {
  const params = new URLSearchParams({ project: projectId });
  if (ticketId) params.set('ticket', ticketId);
  return `/tickets?${params}`;
}
