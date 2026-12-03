import type {
  SearchResponse,
  SearchResult,
  SearchType,
  TaskStatus,
  IdeaStatus,
  TicketStatus,
} from '@taskyard/protocol';
import type { TaskyardDb } from '@taskyard/db';
import { sql, type SQL } from 'drizzle-orm';
import { getProjectRole, isProjectStaff, staffProjectIds } from './project-access.js';

export class SearchError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'SearchError';
    this.statusCode = statusCode;
  }
}

export type SearchOptions = {
  query: string;
  personId: string;
  type?: SearchType;
  projectId?: string;
  allProjects?: boolean;
  collectionId?: string;
  limit?: number;
};

type RankedResult = {
  result: SearchResult;
  exact: number;
  rank: number;
};

type RawSearchRow = {
  id: string;
  short_id: string;
  title: string;
  status: string;
  updated_at: number | null;
  snippet: string;
  exact: number;
  rank: number;
  project_id?: string;
  project_name?: string;
  promoted_project_id?: string | null;
  archived_at?: number | null;
};

const MATCH_START = '\u0001';
const MATCH_END = '\u0002';

export function searchQueryForFts(query: string): string | null {
  const tokens = query.normalize('NFKC').match(/[\p{L}\p{N}_]+/gu)?.slice(0, 12) ?? [];
  if (tokens.length === 0) return null;
  return tokens.map((token) => `"${token}"*`).join(' ');
}

function snippetParts(raw: string) {
  const parts: Array<{ text: string; match: boolean }> = [];
  let match = false;
  for (const text of raw.split(/([\u0001\u0002])/)) {
    if (text === MATCH_START) {
      match = true;
    } else if (text === MATCH_END) {
      match = false;
    } else if (text) {
      parts.push({ text, match });
    }
  }
  return parts;
}

function isoTimestamp(value: number | null): string {
  return new Date((value ?? 0) * 1000).toISOString();
}

function compareResults(a: RankedResult, b: RankedResult): number {
  if (a.exact !== b.exact) return b.exact - a.exact;
  if (a.rank !== b.rank) return a.rank - b.rank;
  return b.result.updated_at.localeCompare(a.result.updated_at);
}

function taskSearch(
  db: TaskyardDb,
  query: string,
  matchQuery: string,
  personId: string,
  projectId: string | undefined,
  limit: number,
): RankedResult[] {
  const projectScope = projectId ? sql`AND tasks.project_id = ${projectId}` : sql.empty();
  const rows = db.all<RawSearchRow>(sql`
    SELECT
      tasks.id,
      tasks.short_id,
      tasks.title,
      tasks.status,
      tasks.project_id,
      projects.name AS project_name,
      tasks.updated_at,
      snippet(task_search, -1, char(1), char(2), ' … ', 24) AS snippet,
      CASE WHEN upper(tasks.short_id) = upper(${query}) THEN 1 ELSE 0 END AS exact,
      bm25(task_search, 10.0, 6.0, 2.0, 1.0, 1.0)
        + CASE WHEN tasks.status IN ('completed', 'cancelled') THEN 0.5 ELSE 0.0 END AS rank
    FROM task_search
    INNER JOIN tasks ON tasks.id = task_search.task_id
    INNER JOIN projects ON projects.id = tasks.project_id
    INNER JOIN project_access ON project_access.project_id = tasks.project_id
      AND project_access.person_id = ${personId}
      AND project_access.role IN ('owner', 'member')
    WHERE task_search MATCH ${matchQuery}
    ${projectScope}
    ORDER BY exact DESC, rank ASC, tasks.updated_at DESC
    LIMIT ${limit}
  `);
  return rows.map((row) => ({
    exact: row.exact,
    rank: row.rank,
    result: {
      type: 'task',
      id: row.id,
      short_id: row.short_id,
      title: row.title,
      status: row.status as TaskStatus,
      project_id: row.project_id!,
      project_name: row.project_name!,
      updated_at: isoTimestamp(row.updated_at),
      snippet: snippetParts(row.snippet),
    },
  }));
}

function ideaSearch(
  db: TaskyardDb,
  query: string,
  matchQuery: string,
  personId: string,
  collectionId: string | undefined,
  limit: number,
): RankedResult[] {
  const collectionScope: SQL = collectionId
    ? sql`AND EXISTS (
        SELECT 1
        FROM collection_ideas AS search_collection_idea
        INNER JOIN collections AS search_collection
          ON search_collection.id = search_collection_idea.collection_id
        WHERE search_collection_idea.idea_id = ideas.id
          AND search_collection_idea.collection_id = ${collectionId}
          AND search_collection.person_id = ${personId}
      )`
    : sql.empty();
  const rows = db.all<RawSearchRow>(sql`
    SELECT
      ideas.id,
      ideas.short_id,
      ideas.title,
      ideas.archived_at,
      ideas.promoted_project_id,
      ideas.updated_at,
      snippet(idea_search, -1, char(1), char(2), ' … ', 24) AS snippet,
      CASE WHEN upper(ideas.short_id) = upper(${query}) THEN 1 ELSE 0 END AS exact,
      bm25(idea_search, 10.0, 6.0, 2.0, 1.0) AS rank
    FROM idea_search
    INNER JOIN ideas ON ideas.id = idea_search.idea_id
    WHERE idea_search MATCH ${matchQuery}
      AND (
        ideas.owner_id = ${personId}
        OR EXISTS (
          SELECT 1 FROM project_access
          WHERE project_access.project_id = ideas.promoted_project_id
            AND project_access.person_id = ${personId}
            AND project_access.role IN ('owner', 'member')
        )
      )
    ${collectionScope}
    ORDER BY exact DESC, rank ASC, ideas.updated_at DESC
    LIMIT ${limit}
  `);
  return rows.map((row) => ({
    exact: row.exact,
    rank: row.rank,
    result: {
      type: 'idea',
      id: row.id,
      short_id: row.short_id,
      title: row.title,
      status: (row.promoted_project_id
        ? 'promoted'
        : row.archived_at
          ? 'archived'
          : 'active') as IdeaStatus,
      promoted_project_id: row.promoted_project_id ?? null,
      updated_at: isoTimestamp(row.updated_at),
      snippet: snippetParts(row.snippet),
    },
  }));
}

function ticketSearch(
  db: TaskyardDb,
  query: string,
  matchQuery: string,
  personId: string,
  projectId: string | undefined,
  limit: number,
): RankedResult[] {
  const projectScope = projectId ? sql`AND tickets.project_id = ${projectId}` : sql.empty();
  const rows = db.all<RawSearchRow>(sql`
    SELECT
      tickets.id,
      ticket_search.short_id,
      tickets.title,
      tickets.status,
      tickets.project_id,
      projects.name AS project_name,
      tickets.updated_at,
      snippet(ticket_search, -1, char(1), char(2), ' … ', 24) AS snippet,
      CASE WHEN upper(ticket_search.short_id) = upper(${query}) THEN 1 ELSE 0 END AS exact,
      bm25(ticket_search, 10.0, 6.0, 2.0, 1.0) AS rank
    FROM ticket_search
    INNER JOIN tickets ON tickets.id = ticket_search.ticket_id
    INNER JOIN projects ON projects.id = tickets.project_id
    INNER JOIN project_access ON project_access.project_id = tickets.project_id
      AND project_access.person_id = ${personId}
    WHERE ticket_search MATCH ${matchQuery}
    ${projectScope}
    ORDER BY exact DESC, rank ASC, tickets.updated_at DESC
    LIMIT ${limit}
  `);
  return rows.map((row) => ({
    exact: row.exact,
    rank: row.rank,
    result: {
      type: 'ticket',
      id: row.id,
      short_id: row.short_id,
      title: row.title,
      status: row.status as TicketStatus,
      project_id: row.project_id!,
      project_name: row.project_name!,
      updated_at: isoTimestamp(row.updated_at),
      snippet: snippetParts(row.snippet),
    },
  }));
}

export function search(db: TaskyardDb, options: SearchOptions): SearchResponse {
  const { personId, projectId, allProjects, collectionId } = options;
  const type = options.type ?? 'task';
  if (!personId) throw new SearchError('Sign in required.', 401);
  const query = options.query.trim();
  if (!query) return { results: [] };
  if (query.length > 200) throw new SearchError('Search query must be 200 characters or fewer');
  if (allProjects && projectId) {
    throw new SearchError('project_id and all_projects cannot be used together');
  }
  if ((type === 'task' || type === 'ticket') && collectionId) {
    throw new SearchError('collection_id is only valid for idea search');
  }
  if (type === 'idea' && (projectId || allProjects)) {
    throw new SearchError('Project scope is only valid for task search, ticket search, or combined search');
  }
  if (type !== 'idea' && !allProjects && !projectId) {
    throw new SearchError('project_id is required for project search unless all_projects is set');
  }
  const canSearchInternal = type !== 'ticket' && staffProjectIds(db, personId).length > 0;
  if ((type === 'task' || type === 'idea') && !canSearchInternal) {
    throw new SearchError('Internal project access is required.', 403);
  }
  if (projectId) {
    const role = getProjectRole(db, personId, projectId);
    if (!role || (type === 'task' && !isProjectStaff(role))) {
      throw new SearchError('Project not found', 404);
    }
  }
  const matchQuery = searchQueryForFts(query);
  if (!matchQuery) return { results: [] };
  const limit = Math.min(100, Math.max(1, Math.floor(options.limit ?? 20)));
  const results: RankedResult[] = [];
  if (canSearchInternal && (type === 'task' || type === 'all')) {
    results.push(
      ...taskSearch(db, query, matchQuery, personId, projectId, limit),
    );
  }
  if (canSearchInternal && (type === 'idea' || type === 'all')) {
    results.push(
      ...ideaSearch(db, query, matchQuery, personId, collectionId, limit),
    );
  }
  if (type === 'ticket' || type === 'all') {
    results.push(
      ...ticketSearch(db, query, matchQuery, personId, projectId, limit),
    );
  }
  return {
    results: results.sort(compareResults).slice(0, limit).map((entry) => entry.result),
  };
}
