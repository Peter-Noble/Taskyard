import type { ProjectRole, TaskPriority } from './api.js';

export const TICKET_TYPES = ['feature', 'bug', 'documentation'] as const;
export const TICKET_STATUSES = ['waiting_for_triage', 'waiting_for_info', 'ready', 'in_progress', 'backlog', 'closed'] as const;
export type TicketType = (typeof TICKET_TYPES)[number];
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export type TicketProject = {
  id: string;
  name: string;
  role: ProjectRole;
};

export type TicketComment = {
  id: number;
  author: string;
  text: string;
  created_at: string;
};

export type Ticket = {
  id: string;
  short_id: string;
  project_id: string;
  title: string;
  description: string;
  type: TicketType;
  priority: TaskPriority | null;
  status: TicketStatus;
  author: string;
  created_at: string;
  updated_at: string;
  task?: { id: string; short_id: string; title: string };
};

export type TicketDetail = Ticket & { comments: TicketComment[] };
