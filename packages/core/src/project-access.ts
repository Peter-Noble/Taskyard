import { people, projectAccess, type TaskyardDb } from '@taskyard/db';
import type { ProjectRole } from '@taskyard/protocol';
import { and, asc, eq, ne, sql } from 'drizzle-orm';
import { normalizeUsername, PeopleError } from './people.js';

export function listProjectRoles(db: TaskyardDb, personId: string) {
  return db.select({ projectId: projectAccess.projectId, role: projectAccess.role })
    .from(projectAccess)
    .where(eq(projectAccess.personId, personId))
    .all();
}

export function getProjectRole(db: TaskyardDb, personId: string, projectId: string) {
  return db.select({ role: projectAccess.role }).from(projectAccess)
    .where(and(eq(projectAccess.personId, personId), eq(projectAccess.projectId, projectId)))
    .get()?.role;
}

export function isProjectStaff(role: ProjectRole | undefined): role is 'owner' | 'member' {
  return role === 'owner' || role === 'member';
}

export function canWorkOnProject(db: TaskyardDb, personId: string, projectId: string) {
  return isProjectStaff(getProjectRole(db, personId, projectId));
}

export function staffProjectIds(db: TaskyardDb, personId: string) {
  return listProjectRoles(db, personId).filter(({ role }) => isProjectStaff(role)).map(({ projectId }) => projectId);
}

export function ownsAProject(db: TaskyardDb, personId: string) {
  return listProjectRoles(db, personId).some(({ role }) => role === 'owner');
}

export function needsFirstProject(db: TaskyardDb, personId: string) {
  const owner = db.select({ personId: projectAccess.personId }).from(projectAccess)
    .where(eq(projectAccess.role, 'owner')).limit(1).get();
  if (owner) return false;

  return db.select({ id: people.id }).from(people)
    .orderBy(asc(people.createdAt), sql`people.rowid`).limit(1).get()?.id === personId;
}

export function listProjectAccess(db: TaskyardDb, projectId: string) {
  return db.select({
    username: people.username,
    display_name: people.displayName,
    role: projectAccess.role,
  }).from(projectAccess)
    .innerJoin(people, eq(people.id, projectAccess.personId))
    .where(eq(projectAccess.projectId, projectId))
    .orderBy(asc(people.username))
    .all();
}

export function setProjectAccess(
  db: TaskyardDb,
  projectId: string,
  username: string,
  role: 'member' | 'guest' | null,
) {
  const person = db.select({ id: people.id }).from(people)
    .where(eq(people.username, normalizeUsername(username))).get();
  if (!person) return false;
  if (getProjectRole(db, person.id, projectId) === 'owner') {
    throw new PeopleError('The project owner keeps their role.', 409);
  }

  if (role === null) {
    db.delete(projectAccess).where(and(
      eq(projectAccess.projectId, projectId),
      eq(projectAccess.personId, person.id),
      ne(projectAccess.role, 'owner'),
    )).run();
  } else {
    db.insert(projectAccess).values({ personId: person.id, projectId, role }).onConflictDoUpdate({
      target: [projectAccess.projectId, projectAccess.personId],
      set: { role },
      setWhere: ne(projectAccess.role, 'owner'),
    }).run();
  }
  return true;
}
