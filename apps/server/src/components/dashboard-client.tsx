'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Machine, Project, SearchResult, Thread } from '@taskyard/protocol';
import { AppShell } from '@/components/app-shell';
import { SearchDialog } from '@/components/search-dialog';
import { ChatStream, StreamHeaderSub } from '@/components/chat-stream';
import { MachineDock, ThreadRailAside, ThreadRailHead } from '@/components/machine-dock';
import { NewThreadModal } from '@/components/new-thread-modal';
import { LiveTaskDetail, LiveTaskRail } from '@/components/live-task-board';
import { WorkspaceSeams, type CompactPanel } from '@/components/workspace-seams';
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

export function DashboardClient({
  initialPanels,
  initialTaskId = null,
}: {
  initialPanels?: PanelVisibility;
  initialTaskId?: string | null;
}) {
  const router = useRouter();
  const { active, loaded: collectionsLoaded, select: selectCollection } = useCollections();
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [centerMode, setCenterMode] = useState<'chat' | 'task'>('chat');
  const [compactPanel, setCompactPanel] = useState<CompactPanel>(initialTaskId ? 'detail' : 'tasks');
  const [modalOpen, setModalOpen] = useState(false);
  const [taskTick, setTaskTick] = useState(0);
  const [selectedTaskUpdatedAt, setSelectedTaskUpdatedAt] = useState<string | null>(null);
  const [liveProjectId, setLiveProjectId] = useState<string | null>(null);
  const [composingTask, setComposingTask] = useState(false);
  const [taskFilter, setTaskFilter] = useState<TaskRailFilterState>(defaultTaskRailFilter);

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
    if (!initialTaskId || !collectionsLoaded) return;
    let cancelled = false;
    void fetch(`/api/tasks/${encodeURIComponent(initialTaskId)}`)
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as { task: { id: string; project_id: string } };
      })
      .then((data) => {
        if (cancelled || !data) return;
        if (active && !active.project_ids.includes(data.task.project_id)) selectCollection(null);
        setLiveProjectId(data.task.project_id);
        setSelectedTaskId(data.task.id);
        setComposingTask(false);
        setCenterMode('task');
        setCompactPanel('detail');
      });
    return () => {
      cancelled = true;
    };
  }, [initialTaskId, collectionsLoaded]); // eslint-disable-line react-hooks/exhaustive-deps

  const liveTaskOpen = centerMode === 'task' && !composingTask && Boolean(selectedTaskId);
  const liveProjectName = visibleProjects.find((project) => project.id === liveProjectId)?.name ?? 'project';

  const events = useEventStream(selectedThreadId);

  const handleSelectedUpdatedAt = useCallback((updatedAt: string | null) => {
    setSelectedTaskUpdatedAt(updatedAt);
  }, []);

  function updateDashboardUrl(taskId?: string) {
    const params = new URLSearchParams();
    if (taskId) params.set('task', taskId);
    const query = params.size ? `?${params.toString()}` : '';
    window.history.replaceState(null, '', `/dashboard${query}`);
  }

  function showChat() {
    setCenterMode('chat');
    setCompactPanel('detail');
    setSelectedTaskId(null);
    setComposingTask(false);
    updateDashboardUrl();
  }

  function showTaskDetail(taskId: string, urlId = taskId) {
    setComposingTask(false);
    setSelectedTaskId(taskId);
    setCenterMode('task');
    setCompactPanel('detail');
    updateDashboardUrl(urlId);
  }

  function handleSearchSelect(result: SearchResult) {
    if (result.type !== 'task') return;
    if (active && !active.project_ids.includes(result.project_id)) selectCollection(null);
    setLiveProjectId(result.project_id);
    showTaskDetail(result.id, result.short_id);
  }

  function handleSelectTask(taskId: string) {
    if (selectedTaskId === taskId && centerMode === 'task' && !composingTask) {
      showChat();
      return;
    }
    showTaskDetail(taskId);
  }

  function handleNewTask() {
    if (!liveProjectId) return;
    setComposingTask(true);
    setSelectedTaskId(null);
    setCenterMode('task');
    setCompactPanel('detail');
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

  const streamTitle =
    centerMode === 'task' && selectedTaskId
      ? null
      : selectedThread
        ? threadTitle(selectedThread)
        : 'Select a thread';

  const taskHead = (
          <header className="panel-head task-rail-head ta35-filter-head">
            <span className="task-rail-head-label">Tasks</span>
            <div className="task-rail-project-wrap">
              <select
                className="form-select task-rail-project"
                aria-label="Project"
                value={liveProjectId ?? ''}
                onChange={(event) => setLiveProjectId(event.target.value || null)}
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
              disabled={!liveProjectId}
              onClick={handleNewTask}
            >
              New task
            </button>
          </header>
  );

  const streamHead = liveTaskOpen ? null : (
          <header
            className="panel-head stream-header"
            aria-label={centerMode === 'task' ? 'Selected task' : 'Selected thread'}
          >
            {centerMode === 'chat' ? (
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
                  <h2 className="stream-title">
                    {composingTask ? `Add new task to ${liveProjectName}` : 'Task'}
                  </h2>
                </div>
                <div className="stream-header-actions">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={showChat}>
                    Back to thread
                  </button>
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
            {centerMode === 'chat' ? (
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
            ) : (
              <div className="center-view task-detail-view">
                <LiveTaskDetail
                  projectId={liveProjectId}
                  projects={visibleProjects}
                  taskId={selectedTaskId}
                  composing={composingTask}
                  refreshKey={taskTick}
                  remoteUpdatedAt={selectedTaskUpdatedAt}
                  onSelectTask={handleSelectTask}
                  onChanged={() => setTaskTick((n) => n + 1)}
                  onCreated={(id) => {
                    setComposingTask(false);
                    setSelectedTaskId(id);
                    setCenterMode('task');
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
        <SearchDialog
          entity="task"
          scopeId={liveProjectId}
          scopeLabel={liveProjectName}
          disabled={!liveProjectId}
          onSelect={handleSearchSelect}
        />
      )}
    >
      <WorkspaceSeams
        initialPanels={initialPanels}
        compactPanel={compactPanel}
        onCompactPanelChange={setCompactPanel}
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
