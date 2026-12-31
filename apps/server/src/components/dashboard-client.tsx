'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import type { Machine, Project, SearchResult, Thread } from '@taskyard/protocol';
import { TaskShortcuts } from './task-shortcuts';
import { AppShell } from '@/components/app-shell';
import { SearchDialog } from '@/components/search-dialog';
import { ChatStream, StreamHeaderSub } from '@/components/chat-stream';
import { MachineDock, ThreadRailAside, ThreadRailHead } from '@/components/machine-dock';
import { NewThreadModal } from '@/components/new-thread-modal';
import type { QuestionDrafts } from './question-card';
import { LiveTaskDetail, LiveTaskRail, type TaskReference } from '@/components/live-task-board';
import { WorkspaceSeams } from '@/components/workspace-seams';
import { type PanelVisibility } from '@/lib/panel-visibility';
import { useEventStream } from '@/lib/hooks/use-event-stream';
import { useJsonFetch } from '@/lib/hooks/use-json-fetch';
import { useCollections } from '@/components/collection-provider';
import { projectsInCollection, threadsInCollection } from '@/lib/active-collection';
import { threadTitle } from '@/lib/format-ui';
import {
  TaskRailFilterButton,
  defaultTaskRailFilter,
  type TaskRailFilterState,
} from '@/components/task-rail-filter';

type MachinesResponse = {
  machines: Array<Machine & { port_utilization?: { used: number; total: number } }>;
};

type ThreadsResponse = { threads: Thread[] };
type ProjectsResponse = { projects: Project[] };

export function DashboardClient({ initialPanels }: { initialPanels?: PanelVisibility }) {
  const router = useRouter();
  const params = useSearchParams();
  const headerDesign = params.get('ta-85-design');
  const requestedTaskId = params.get('task');
  const composingTask = !requestedTaskId && params.get('new') === '1';
  const { active, loaded: collectionsLoaded, select: selectCollection } = useCollections();
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [resolvedTask, setResolvedTask] = useState<{ urlId: string; id: string | null } | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [focusTask, setFocusTask] = useState<string | null>(null);
  const [questionDrafts] = useState<QuestionDrafts>(() => new Map());
  const [drafts] = useState(() => new Map<string, { text: string; files: File[] }>());
  const [taskTick, setTaskTick] = useState(0);
  const [selectedTaskUpdatedAt, setSelectedTaskUpdatedAt] = useState<string | null>(null);
  const [liveProjectId, setLiveProjectId] = useState<string | null>(null);
  const [taskFilter, setTaskFilter] = useState<TaskRailFilterState>(defaultTaskRailFilter);
  const currentTask = resolvedTask?.urlId === requestedTaskId ? resolvedTask : null;
  const selectedTaskId = currentTask?.id ?? null;
  const detailOpen = Boolean(requestedTaskId || composingTask);

  const { data: machinesData } = useJsonFetch<MachinesResponse>('/api/machines');
  const { data: threadsData, refresh: refreshThreads } = useJsonFetch<ThreadsResponse>('/api/threads');
  const { data: projectsData } = useJsonFetch<ProjectsResponse>('/api/projects', 0);

  const threads = threadsData?.threads ?? [];
  const machines = machinesData?.machines ?? [];
  const projects = projectsData?.projects ?? [];
  const visibleProjects = useMemo(
    () => projectsInCollection(projects, active),
    [active, projects],
  );
  const visibleThreads = useMemo(
    () => threadsInCollection(threads, active),
    [active, threads],
  );

  const selectedThread = useMemo(
    () => visibleThreads.find((t) => t.id === selectedThreadId) ?? null,
    [visibleThreads, selectedThreadId],
  );

  useEffect(() => {
    if (selectedThread?.project_id) setLiveProjectId(selectedThread.project_id);
  }, [selectedThread?.id, selectedThread?.project_id]);

  useEffect(() => {
    if (liveProjectId || visibleProjects.length === 0) return;
    setLiveProjectId(visibleProjects[0]?.id ?? null);
  }, [liveProjectId, visibleProjects]);

  useEffect(() => {
    if (!active) return;
    if (liveProjectId && visibleProjects.some((project) => project.id === liveProjectId)) return;
    setLiveProjectId(visibleProjects[0]?.id ?? null);
  }, [active, liveProjectId, visibleProjects]);

  useEffect(() => {
    if (!requestedTaskId || !collectionsLoaded) return;
    const controller = new AbortController();
    void fetch(`/api/tasks/${encodeURIComponent(requestedTaskId)}`, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as { task: { id: string; project_id: string } };
      })
      .then((data) => {
        if (controller.signal.aborted) return;
        if (data) {
          if (active && !active.project_ids.includes(data.task.project_id)) selectCollection(null);
          setLiveProjectId(data.task.project_id);
        }
        setResolvedTask({ urlId: requestedTaskId, id: data?.task.id ?? null });
      })
      .catch(() => {
        if (!controller.signal.aborted) setResolvedTask({ urlId: requestedTaskId, id: null });
      });
    return () => controller.abort();
  }, [requestedTaskId, collectionsLoaded, active, selectCollection]);

  const liveProjectName = visibleProjects.find((project) => project.id === liveProjectId)?.name ?? 'project';

  const events = useEventStream(selectedThreadId);

  const handleSelectedUpdatedAt = useCallback((updatedAt: string | null) => {
    setSelectedTaskUpdatedAt(updatedAt);
  }, []);

  function dashboardUrl(query: Record<string, string> = {}) {
    const next = new URLSearchParams(query);
    return next.size ? `/dashboard?${next}` : '/dashboard';
  }

  function showChat() {
    if (detailOpen) window.history.replaceState(null, '', dashboardUrl());
  }

  function showTaskDetail(task: TaskReference, replace = false) {
    setResolvedTask({ urlId: task.short_id, id: task.id });
    const href = dashboardUrl({ task: task.short_id });
    if (href === window.location.pathname + window.location.search) return;
    if (replace) window.history.replaceState(null, '', href);
    else window.history.pushState(null, '', href);
  }

  function handleSearchSelect(result: SearchResult) {
    if (result.type !== 'task') return;
    if (active && !active.project_ids.includes(result.project_id)) selectCollection(null);
    setLiveProjectId(result.project_id);
    showTaskDetail(result);
  }

  function handleSelectTask(task: TaskReference) {
    if (selectedTaskId === task.id) {
      showChat();
      return;
    }
    showTaskDetail(task);
  }

  function handleNewTask() {
    if (!liveProjectId) return;
    if (!composingTask) window.history.pushState(null, '', dashboardUrl({ new: '1' }));
  }

  function handleSelectThread(id: string) {
    setSelectedThreadId(id);
    showChat();
  }

  function handleCreated(id: string) {
    refreshThreads();
    setSelectedThreadId(id);
    showChat();
  }

  const streamTitle = selectedThread ? threadTitle(selectedThread) : 'Select a thread';

  const taskHead = (
          <header className="panel-head task-rail-head ta35-filter-head">
            <span className="task-rail-head-label">Tasks</span>
            <div className="task-rail-project-wrap">
              <select
                className="form-select task-rail-project"
                aria-label="Project"
                aria-keyshortcuts="Alt+P"
                title="Switch project (Alt+P)"
                value={liveProjectId ?? ''}
                onChange={(event) => {
                  if (requestedTaskId) {
                    showChat();
                    setResolvedTask(null);
                    setSelectedTaskUpdatedAt(null);
                  }
                  setLiveProjectId(event.target.value || null);
                }}
              >
                {visibleProjects.length === 0 ? <option value="">No projects</option> : null}
                {visibleProjects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
              </select>
            </div>
            <TaskRailFilterButton value={taskFilter} onChange={setTaskFilter} />
            <button
              type="button"
              className="btn btn-primary btn-rail-new"
              aria-keyshortcuts="Alt+N"
              title="New task (Alt+N)"
              disabled={!liveProjectId}
              onClick={handleNewTask}
            >
              New task
            </button>
          </header>
  );

  const streamHead = requestedTaskId ? null : (
          <header
            className="panel-head stream-header"
            aria-label={composingTask ? 'New task' : 'Selected thread'}
          >
            {!composingTask ? (
              <div className="stream-header-view">
                <div className="stream-header-main">
                  <h2 className="stream-title">{streamTitle}</h2>
                  <p className="stream-sub">
                    {selectedThread ? (
                      <StreamHeaderSub thread={selectedThread} />
                    ) : (
                      'Choose a thread from the rail or machine dock'
                    )}
                  </p>
                </div>
                {selectedThread ? (
                  <div className="stream-header-actions">
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => router.push(`/threads/${selectedThread.id}`)}
                    >
                      Thread detail
                    </button>
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="stream-header-view stream-header-task">
                <div className="stream-header-main">
                  <h2 className="stream-title">Add new task to {liveProjectName}</h2>
                </div>
              </div>
            )}
          </header>
  );

  const threadHead = <ThreadRailHead onNewThread={() => setModalOpen(true)} />;

  const taskBody = (
            <LiveTaskRail
              key={liveProjectId}
              projectId={liveProjectId}
              selectedTaskId={selectedTaskId}
              onSelectTask={handleSelectTask}
              onSelectedUpdatedAt={handleSelectedUpdatedAt}
              filter={taskFilter}
            />
  );

  const streamBody = (
          <section className="stream-panel" aria-label="Center panel">
            {!detailOpen ? (
              <div className="center-view">
                <div className="stream-body">
                  {selectedThread ? (
                    <ChatStream thread={selectedThread} events={events} />
                  ) : (
                    <div className="empty-state" style={{ padding: 'var(--space-5)' }}>
                      No thread selected. Create one or pick from the rail when workers are connected.
                    </div>
                  )}
                </div>
              </div>
            ) : requestedTaskId && !selectedTaskId ? (
              <p className="empty-state" role="status">{currentTask ? 'Task unavailable.' : 'Loading task…'}</p>
            ) : (
              <div className="center-view task-detail-view">
                <LiveTaskDetail
                  questionDrafts={questionDrafts}
                  drafts={drafts}
                  focusComment={focusTask === selectedTaskId}
                  onFocused={() => setFocusTask(null)}
                  projectId={liveProjectId}
                  projects={visibleProjects}
                  taskId={selectedTaskId}
                  composing={composingTask}
                  refreshKey={taskTick}
                  remoteUpdatedAt={selectedTaskUpdatedAt}
                  onSelectTask={handleSelectTask}
                  onChanged={() => setTaskTick((n) => n + 1)}
                  onCreated={(task) => {
                    if (window.location.pathname === '/dashboard' && new URLSearchParams(window.location.search).get('new') === '1') {
                      showTaskDetail(task, true);
                    }
                    setTaskTick((n) => n + 1);
                  }}
                  onCancelCreate={showChat}
                />
              </div>
            )}
          </section>
  );

  const threadBody = (
          <ThreadRailAside
            threads={visibleThreads}
            selectedThreadId={selectedThreadId}
            onSelect={handleSelectThread}
          />
  );

  const workers = (
        <MachineDock
          machines={machines}
          threads={visibleThreads}
          selectedThreadId={selectedThreadId}
          onSelectThread={handleSelectThread}
        />
  );

  return (
    <AppShell
      actions={(
        <>
        {headerDesign && (
          <select aria-label="Header preview" data-header-preview={headerDesign} value={headerDesign}
            onChange={event => {
              const query = new URLSearchParams(params);
              query.set('ta-85-design', event.target.value);
              router.replace('?' + query);
            }}>
            <option value="A">A · 28px controls</option>
            <option value="B">B · 24px controls</option>
            <option value="C">C · 84px headers</option>
            <option value="D">D · Single row when wide</option>
            <option value="E">E · Type after title</option>
            <option value="F">F · Assignee after title, status after category</option>
            <option value="G">G · 84px with Details top right</option>
            <option value="H">H · Flexible gap before Details</option>
            <option value="original">Current</option>
          </select>
        )}
        <SearchDialog
          entity="task"
          scopeId={liveProjectId}
          scopeLabel={liveProjectName}
          disabled={!liveProjectId}
          onSelect={handleSearchSelect}
        />
        </>
      )}
    >
      <TaskShortcuts projects={visibleProjects} onNew={handleNewTask} onNavigate={setFocusTask}
        onProject={id => {
          if (id === liveProjectId) return;
          showChat();
          setLiveProjectId(id);
        }} />
      <WorkspaceSeams
        initialPanels={initialPanels}
        detailOpen={detailOpen}
        taskHead={taskHead}
        taskBody={taskBody}
        streamHead={streamHead}
        streamBody={streamBody}
        threadHead={threadHead}
        threadBody={threadBody}
        workers={workers}
      />

      <NewThreadModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onCreated={handleCreated}
      />
    </AppShell>
  );
}
