import { ideas, projectAccess, projects, tasks, threads } from '@taskyard/db';
import { and, asc, count, eq, inArray, max, ne, notInArray } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import type { TaskyardDb } from '@taskyard/db';
import type { CreateProjectRequest, ProjectTaskCounts, UpdateProjectRequest } from '@taskyard/protocol';
import { formatProject } from './format.js';
import { getProjectRole, isProjectStaff, listProjectRoles, needsFirstProject, ownsAProject } from './project-access.js';

export class ProjectError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProjectError';
  }
}

export function isValidHttpsRepoUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function normalizeRepoUrl(value: string | null | undefined): string | null {
  if (value == null) return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

function assertRepoUrl(repoUrl: string | null | undefined): string | null {
  const normalized = normalizeRepoUrl(repoUrl);
  if (normalized && !isValidHttpsRepoUrl(normalized)) {
    throw new ProjectError('Repository URL must use HTTPS');
  }
  return normalized;
}

const TASK_COUNT_STATUSES = ['backlog', 'open', 'ready', 'in_progress', 'review', 'merge', 'waiting'] as const;

export function emptyTaskCounts(): ProjectTaskCounts {
  return { backlog: 0, open: 0, ready: 0, in_progress: 0, review: 0, merge: 0, waiting: 0 };
}

function isTaskCountStatus(status: string): status is keyof ProjectTaskCounts {
  return (TASK_COUNT_STATUSES as readonly string[]).includes(status);
}

function taskCountsByProject(db: TaskyardDb): Map<string, ProjectTaskCounts> {
  const rows = db
    .select({
      projectId: tasks.projectId,
      status: tasks.status,
      value: count(),
    })
    .from(tasks)
    .groupBy(tasks.projectId, tasks.status)
    .all();

  const map = new Map<string, ProjectTaskCounts>();
  for (const row of rows) {
    if (!isTaskCountStatus(row.status)) continue;
    const counts = map.get(row.projectId) ?? emptyTaskCounts();
    counts[row.status] = row.value;
    map.set(row.projectId, counts);
  }
  return map;
}

function countActiveThreads(db: TaskyardDb, projectId: string): number {
  const row = db
    .select({ value: count() })
    .from(threads)
    .where(
      and(
        eq(threads.projectId, projectId),
        notInArray(threads.status, ['completed', 'error', 'closed']),
      ),
    )
    .get();
  return row?.value ?? 0;
}

function projectOrder() {
  return [asc(projects.sortOrder), asc(projects.createdAt)] as const;
}

function presentProjects(db: TaskyardDb, rows: Array<typeof projects.$inferSelect>, personId?: string) {
  const counts = taskCountsByProject(db);
  const origins = rows.length
    ? db
        .select({ id: ideas.id, shortId: ideas.shortId, projectId: ideas.promotedProjectId })
        .from(ideas)
        .where(inArray(ideas.promotedProjectId, rows.map((row) => row.id)))
        .all()
    : [];
  const originByProject = new Map(origins.map((row) => [row.projectId, row]));
  return rows.map((row) => {
    const origin = originByProject.get(row.id);
    return {
      ...formatProject(row),
      active_threads: countActiveThreads(db, row.id),
      task_counts: counts.get(row.id) ?? emptyTaskCounts(),
      origin_idea_id: origin?.id ?? null,
      origin_idea_short_id: origin?.shortId ?? null,
      ...(personId ? { role: getProjectRole(db, personId, row.id) } : {}),
    };
  });
}

export function listProjects(db: TaskyardDb, opts?: { includeArchived?: boolean; personId?: string }) {
  const conditions = [];
  if (!opts?.includeArchived) conditions.push(eq(projects.archived, false));
  if (opts?.personId) {
    const ids = listProjectRoles(db, opts.personId)
      .filter(({ role }) => isProjectStaff(role)).map(({ projectId }) => projectId);
    conditions.push(inArray(projects.id, ids));
  }
  const rows = db.select().from(projects).where(and(...conditions)).orderBy(...projectOrder()).all();
  return presentProjects(db, rows, opts?.personId);
}

export function getProjectById(db: TaskyardDb, id: string) {
  return db.select().from(projects).where(eq(projects.id, id)).get();
}

function assertUniqueName(db: TaskyardDb, name: string, excludeId?: string): void {
  const existing = excludeId
    ? db
        .select()
        .from(projects)
        .where(and(eq(projects.name, name), ne(projects.id, excludeId)))
        .get()
    : db.select().from(projects).where(eq(projects.name, name)).get();
  if (existing) throw new ProjectError(`Project name already in use: ${name}`);
}

export function createProject(db: TaskyardDb, req: CreateProjectRequest) {
  const name = req.name.trim();
  if (!name) throw new ProjectError('Project name is required');

  const repoUrl = assertRepoUrl(req.repo_url);
  assertUniqueName(db, name);

  const id = randomUUID();
  const maxOrder = db.select({ value: max(projects.sortOrder) }).from(projects).get();
  db.insert(projects)
    .values({
      id,
      name,
      repoUrl,
      defaultBranch: req.default_branch?.trim() || 'main',
      sortOrder: (maxOrder?.value ?? -1) + 1,
    })
    .run();

  const row = getProjectById(db, id)!;
  return presentProjects(db, [row])[0]!;
}

export function createOwnedProject(
  db: TaskyardDb,
  req: CreateProjectRequest,
  personId: string,
  allowFirstProject = false,
) {
  return db.transaction((tx) => {
    const firstProject = allowFirstProject && needsFirstProject(tx, personId);
    if (!firstProject && !ownsAProject(tx, personId)) return null;

    const project = createProject(tx, req);
    const projectIds = firstProject
      ? tx.select({ id: projects.id }).from(projects).all().map(({ id }) => id)
      : [project.id];
    for (const projectId of projectIds) {
      tx.insert(projectAccess).values({ projectId, personId, role: 'owner' }).onConflictDoUpdate({
        target: [projectAccess.projectId, projectAccess.personId],
        set: { role: 'owner' },
      }).run();
    }
    return { ...project, role: 'owner' as const };
  }, { behavior: 'immediate' });
}

/** Places `ids` in that order, leaving every other project in its current slot. */
export function reorderProjects(db: TaskyardDb, ids: string[]) {
  if (ids.length === 0) throw new ProjectError('ids is required');
  if (new Set(ids).size !== ids.length) throw new ProjectError('Duplicate project id in order');

  const all = db.select().from(projects).orderBy(...projectOrder()).all();
  const known = new Set(all.map((row) => row.id));
  for (const id of ids) {
    if (!known.has(id)) throw new ProjectError(`Project not found: ${id}`);
  }

  const moving = new Set(ids);
  const queue = [...ids];
  const nextIds = all.map((row) => (moving.has(row.id) ? queue.shift()! : row.id));

  db.transaction((tx) => {
    nextIds.forEach((id, index) => {
      tx.update(projects).set({ sortOrder: index }).where(eq(projects.id, id)).run();
    });
  });

  return listProjects(db, { includeArchived: true });
}

export function updateProject(db: TaskyardDb, id: string, req: UpdateProjectRequest) {
  const existing = getProjectById(db, id);
  if (!existing) return null;

  const values: Partial<typeof projects.$inferInsert> = {};

  if (req.name !== undefined) {
    const name = req.name.trim();
    if (!name) throw new ProjectError('Project name is required');
    assertUniqueName(db, name, id);
    values.name = name;
  }

  if (req.repo_url !== undefined) {
    values.repoUrl = assertRepoUrl(req.repo_url);
  }

  if (req.default_branch !== undefined) {
    const branch = req.default_branch.trim();
    if (!branch) throw new ProjectError('Default branch is required');
    values.defaultBranch = branch;
  }

  if (req.archived !== undefined) {
    values.archived = req.archived;
    values.archivedAt = req.archived ? new Date() : null;
  }

  if (Object.keys(values).length === 0) {
    return presentProjects(db, [existing])[0]!;
  }

  db.update(projects).set(values).where(eq(projects.id, id)).run();
  const row = getProjectById(db, id)!;
  return presentProjects(db, [row])[0]!;
}
