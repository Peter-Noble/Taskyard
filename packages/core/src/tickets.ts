import { randomUUID } from 'node:crypto';
import { projectAccess, projects, tasks, ticketComments, tickets, type TaskyardDb } from '@taskyard/db';
import { TASK_PRIORITIES, TICKET_STATUSES, TICKET_TYPES, type Ticket, type TicketDetail, type TicketProject } from '@taskyard/protocol';
import { and, asc, count, desc, eq, inArray, max, ne, sql } from 'drizzle-orm';
import type { PersonRecord } from './people.js';
import { getProjectRole, isProjectStaff, listProjectRoles } from './project-access.js';
import { createTask, getTaskById } from './tasks.js';

export class TicketError extends Error {
  constructor(message: string, readonly statusCode = 400) {
    super(message);
  }
}

function ticketText(value: unknown, label: string, limit: number) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > limit) {
    throw new TicketError(`${label} must be 1–${limit} characters.`);
  }
  return value.trim();
}

function ticketType(value: unknown) {
  const type = TICKET_TYPES.find((candidate) => candidate === value);
  if (!type) throw new TicketError('Choose a ticket type.');
  return type;
}

function ticketPriority(value: unknown) {
  if (value === null) return null;
  const priority = TASK_PRIORITIES.find((candidate) => candidate === value);
  if (!priority) throw new TicketError('Choose a ticket priority.');
  return priority;
}

function requireTicketProject(db: TaskyardDb, personId: string, projectId: string) {
  const role = getProjectRole(db, personId, projectId);
  if (!role) throw new TicketError('Project not found.', 404);
  return role;
}

function requireTicket(db: TaskyardDb, personId: string, id: string) {
  const key = id.trim();
  const match = /^TKT-([1-9]\d*)$/i.exec(key);
  const number = match ? Number(match[1]) : NaN;
  const lookup = Number.isSafeInteger(number)
    ? eq(tickets.number, number)
    : eq(tickets.id, key);
  const row = db.select().from(tickets).where(lookup).get();
  const role = row && getProjectRole(db, personId, row.projectId);
  if (!row || !role) throw new TicketError('Ticket not found.', 404);
  return { row, role };
}

function presentTicket(db: TaskyardDb, row: typeof tickets.$inferSelect, canTriage: boolean): Ticket {
  const task = canTriage && row.taskId
    ? db.select({ id: tasks.id, short_id: tasks.shortId, title: tasks.title }).from(tasks)
      .where(and(eq(tasks.id, row.taskId), eq(tasks.projectId, row.projectId))).get()
    : undefined;
  return {
    id: row.id,
    short_id: `TKT-${row.number}`,
    project_id: row.projectId,
    title: row.title,
    description: row.description,
    type: row.type,
    priority: row.priority,
    status: row.status,
    author: row.authorName,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
    ...(task ? { task } : {}),
  };
}

export function listTicketProjects(db: TaskyardDb, personId: string): TicketProject[] {
  return db.select({ id: projects.id, name: projects.name, role: projectAccess.role })
    .from(projectAccess).innerJoin(projects, eq(projects.id, projectAccess.projectId))
    .where(eq(projectAccess.personId, personId))
    .orderBy(asc(projects.name)).all();
}

export function getTicketStatusSummary(db: TaskyardDb, personId: string) {
  const summary = db.select({
    open: count(),
    triage: sql<number>`count(*) filter (where ${tickets.status} = 'waiting_for_triage')`,
  }).from(tickets)
    .innerJoin(projectAccess, eq(tickets.projectId, projectAccess.projectId))
    .where(and(
      eq(projectAccess.personId, personId),
      inArray(projectAccess.role, ['owner', 'member']),
      ne(tickets.status, 'closed'),
    )).get();

  return { hasTriage: Boolean(summary?.triage), hasOpen: Boolean(summary?.open) };
}

export function listTickets(db: TaskyardDb, personId: string, projectId?: string) {
  const roles = projectId
    ? [{ projectId, role: requireTicketProject(db, personId, projectId) }]
    : listProjectRoles(db, personId);
  const byProject = new Map(roles.map(({ projectId, role }) => [projectId, role]));
  return db.select().from(tickets).where(inArray(tickets.projectId, [...byProject.keys()]))
    .orderBy(desc(tickets.updatedAt), desc(tickets.id)).all()
    .map((row) => presentTicket(db, row, isProjectStaff(byProject.get(row.projectId))));
}

export function getTicket(db: TaskyardDb, personId: string, id: string): TicketDetail {
  const { row, role } = requireTicket(db, personId, id);
  const comments = db.select().from(ticketComments).where(eq(ticketComments.ticketId, row.id))
    .orderBy(asc(ticketComments.id)).all().map((comment) => ({
      id: comment.id,
      author: comment.authorName,
      text: comment.text,
      created_at: comment.createdAt.toISOString(),
    }));
  return { ...presentTicket(db, row, isProjectStaff(role)), comments };
}

export function createTicket(
  db: TaskyardDb,
  person: PersonRecord,
  projectId: string,
  input: { title?: unknown; description?: unknown; type?: unknown; priority?: unknown },
): TicketDetail {
  return db.transaction((tx) => {
    const role = requireTicketProject(tx, person.id, projectId);
    const canTriage = isProjectStaff(role);
    if (input.priority != null && !canTriage) {
      throw new TicketError('Project staff can set ticket priority.', 403);
    }
    const now = new Date();
    const latest = tx.select({ number: max(tickets.number) }).from(tickets).get();
    const row = tx.insert(tickets).values({
      id: randomUUID(),
      number: (latest?.number ?? 0) + 1,
      projectId,
      authorId: person.id,
      authorName: person.displayName,
      title: ticketText(input.title, 'Title', 200),
      description: ticketText(input.description, 'Description', 20000),
      type: ticketType(input.type),
      priority: ticketPriority(input.priority ?? null),
      createdAt: now,
      updatedAt: now,
    }).returning().get();
    return { ...presentTicket(tx, row, canTriage), comments: [] };
  }, { behavior: 'immediate' });
}

export function commentOnTicket(
  db: TaskyardDb, person: PersonRecord, id: string, text: unknown, authorName = person.displayName,
) {
  return db.transaction((tx) => {
    const { row } = requireTicket(tx, person.id, id);
    const now = new Date();
    tx.insert(ticketComments).values({
      ticketId: row.id, authorId: person.id, authorName,
      text: ticketText(text, 'Comment', 20000), createdAt: now,
    }).run();
    tx.update(tickets).set({ updatedAt: now }).where(eq(tickets.id, row.id)).run();
    return getTicket(tx, person.id, row.id);
  });
}

function requireTriage(db: TaskyardDb, personId: string, id: string) {
  const { row, role } = requireTicket(db, personId, id);
  if (!isProjectStaff(role)) throw new TicketError('Project staff can triage tickets.', 403);
  return row;
}

export function updateTicket(
  db: TaskyardDb,
  personId: string,
  id: string,
  input: { type?: unknown; priority?: unknown; status?: unknown; task_id?: unknown },
) {
  return db.transaction((tx) => {
    const row = requireTriage(tx, personId, id);
    const values: Partial<typeof tickets.$inferInsert> = {};
    if (input.type !== undefined) values.type = ticketType(input.type);
    if (input.priority !== undefined) values.priority = ticketPriority(input.priority);
    if (input.status !== undefined) {
      const status = TICKET_STATUSES.find((value) => value === input.status);
      if (!status) throw new TicketError('Choose a ticket status.');
      values.status = status;
    }
    if (input.task_id === null) {
      values.taskId = null;
    } else if (input.task_id !== undefined) {
      const task = getTaskById(tx, ticketText(input.task_id, 'Task ID', 200));
      if (!task || task.project_id !== row.projectId) throw new TicketError('Task not found in this project.', 404);
      values.taskId = task.id;
    }
    if (Object.keys(values).length) {
      tx.update(tickets).set({ ...values, updatedAt: new Date() }).where(eq(tickets.id, row.id)).run();
    }
    return getTicket(tx, personId, row.id);
  });
}

export function createTaskFromTicket(db: TaskyardDb, person: PersonRecord, id: string) {
  return db.transaction((tx) => {
    const row = requireTriage(tx, person.id, id);
    if (row.taskId) throw new TicketError('This ticket already has a linked task.', 409);
    const task = createTask(tx, {
      project_id: row.projectId,
      title: row.title,
      description: row.description,
      task_type: row.type,
      priority: row.priority ?? undefined,
    }, person.displayName);
    tx.update(tickets).set({ taskId: task.id, updatedAt: new Date() }).where(eq(tickets.id, row.id)).run();
    return getTicket(tx, person.id, row.id);
  });
}
