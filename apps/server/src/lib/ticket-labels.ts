import type { TicketStatus } from '@taskyard/protocol';

export const ticketStatuses: Record<TicketStatus, { label: string; badge: string }> = {
  waiting_for_triage: { label: 'Waiting for triage', badge: 'badge-task-review' },
  waiting_for_info: { label: 'Waiting for info', badge: 'badge-task-waiting' },
  ready: { label: 'Ready', badge: 'badge-task-ready' },
  in_progress: { label: 'In progress', badge: 'badge-task-progress' },
  backlog: { label: 'Backlog', badge: 'badge-task-backlog' },
  closed: { label: 'Closed', badge: 'badge-task-done' },
};
