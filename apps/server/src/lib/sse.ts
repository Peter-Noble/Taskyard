import type { TaskyardDb } from '@taskyard/db';
import {
  canReadThread, canWorkOnProject, getDb, listAllEvents, listProjectTaskDependencies,
  listTasks, listThreadEvents, staffProjectIds,
} from '@taskyard/core';

type PollFn = (db: TaskyardDb, sinceId: number) => Array<{ id: number; skip?: boolean }> | null;

export function createSseResponse(poll: PollFn, sinceParam: string | null): Response {
  const since = Number(sinceParam ?? '0');
  const encoder = new TextEncoder();
  let interval: ReturnType<typeof setInterval> | undefined;

  const stream = new ReadableStream({
    start(controller) {
      const db = getDb();
      let lastId = since;

      const tick = () => {
        try {
          const items = poll(db, lastId);
          if (!items) {
            clearInterval(interval);
            controller.close();
            return;
          }
          for (const item of items) {
            lastId = Math.max(lastId, item.id);
            if (!item.skip) controller.enqueue(encoder.encode(`data: ${JSON.stringify(item)}\n\n`));
          }
        } catch (err) {
          console.error('SSE poll error:', err);
        }
      };

      interval = setInterval(tick, 1000);
      tick();
    },
    cancel() {
      if (interval) clearInterval(interval);
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}

export function threadEventsSse(threadId: string, personId: string, sinceParam: string | null): Response {
  return createSseResponse(
    (db, sinceId) => staffProjectIds(db, personId).length > 0 && canReadThread(db, threadId, personId)
      ? listThreadEvents(db, threadId, { sinceId, limit: 100 })
      : null,
    sinceParam,
  );
}

export function allEventsSse(sinceParam: string | null, personId: string): Response {
  return createSseResponse(
    (db, sinceId) => {
      if (staffProjectIds(db, personId).length === 0) return null;
      return listAllEvents(db, { sinceId, limit: 100 }).map((item) =>
        !item.thread_id || canReadThread(db, item.thread_id, personId)
          ? item
          : { id: item.id, skip: true },
      );
    },
    sinceParam,
  );
}

/** Pushes the project task list whenever it changes. The first frame is the current list. */
export function projectTasksSse(projectId: string, personId: string, includeDependencies = false): Response {
  const encoder = new TextEncoder();
  let interval: ReturnType<typeof setInterval> | undefined;

  const stream = new ReadableStream({
    start(controller) {
      const db = getDb();
      let last = '';

      const tick = () => {
        try {
          if (!canWorkOnProject(db, personId, projectId)) {
            clearInterval(interval);
            controller.close();
            return;
          }
          const tasks = listTasks(db, { projectId });
          const payload = JSON.stringify(includeDependencies
            ? { tasks, dependencies: listProjectTaskDependencies(db, projectId) }
            : tasks);
          if (payload === last) return;
          last = payload;
          controller.enqueue(encoder.encode(`data: ${payload}\n\n`));
        } catch (err) {
          console.error('SSE task poll error:', err);
        }
      };

      interval = setInterval(tick, 1000);
      tick();
    },
    cancel() {
      if (interval) clearInterval(interval);
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}
