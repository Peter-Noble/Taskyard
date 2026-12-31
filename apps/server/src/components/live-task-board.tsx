'use client';
import { useSearchParams } from 'next/navigation';
import { ReviewActions } from './review-actions';

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { COMMENT_IMAGE_TYPES, MAX_COMMENT_IMAGES, MAX_IMAGE_BYTES } from '@taskyard/protocol';
import { QuestionCard, type QuestionDrafts } from './question-card';
import { TaskBackButton } from './workspace-seams';
import { StatusShortcut } from './task-shortcuts';
import { CommentImages, DraftImage } from './comment-images';
import type { Project, Task, TaskDetail, TaskStatus } from '@taskyard/protocol';
import { useSessionPerson } from '@/components/providers';
import {
  TaskLabelCreateFields,
  TaskLabelPills,
  type TaskLabelValues,
} from '@/components/task-label-fields';
import {
  sortTasksForRail,
  taskPassesRailFilter,
  type TaskRailFilterState,
} from '@/components/task-rail-filter';
import { categoriesFromTasks, TASK_STATUS_LABELS } from '@/lib/task-labels';
import { ChatCommentComposer, ChatMessage } from '@/components/chat-message';
import { MarkdownMessage } from '@/components/markdown-message';
import { fetchTasksForProject, type ApiTask } from '@/lib/tasks-api';
import { TaskGroupedList, taskGroupKey } from '@/components/task-grouped-list';
import { TaskRailCardContent } from '@/components/task-rail-card';

const NO_CATEGORY_SUGGESTIONS: string[] = [];

function useProjectCategorySuggestions(projectId: string | null | undefined, refreshKey = 0) {
  const [result, setResult] = useState<{ projectId: string; suggestions: string[] }>();
  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    void fetch(`/api/tasks?project_id=${encodeURIComponent(projectId)}`)
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as { tasks?: Task[] };
        if (cancelled) return;
        setResult({ projectId, suggestions: categoriesFromTasks(data.tasks ?? []) });
      })
      .catch(() => {
        /* suggestions are optional */
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, refreshKey]);
  return result && result.projectId === projectId ? result.suggestions : NO_CATEGORY_SUGGESTIONS;
}

const STATUSES: TaskStatus[] = [
  'open', 'ready', 'in_progress', 'waiting', 'review', 'merge', 'completed', 'backlog', 'cancelled',
];

function badgeClass(status: TaskStatus): string {
  switch (status) {
    case 'ready':
      return 'badge-agent-ready';
    case 'open':
      return 'badge-task-open';
    case 'in_progress':
      return 'badge-task-progress';
    case 'review':
      return 'badge-task-review';
    case 'merge':
      return 'badge-task-merge';
    case 'waiting':
      return 'badge-task-waiting';
    case 'completed':
      return 'badge-task-done';
    default:
      return 'badge-task-backlog';
  }
}

async function readError(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: string };
    return body.error || `HTTP ${res.status}`;
  } catch {
    return `HTTP ${res.status}`;
  }
}

type TaskDependency = { taskId: string; dependsOnId: string };
type ProjectTaskSnapshot = { tasks: Task[]; dependencies: TaskDependency[] };
export type TaskReference = Pick<Task, 'id' | 'short_id'>;

export function LiveTaskRail({
  projectId,
  selectedTaskId,
  onSelectTask,
  onSelectedUpdatedAt,
  filter,
}: {
  projectId: string | null;
  selectedTaskId: string | null;
  onSelectTask: (task: TaskReference) => void;
  onSelectedUpdatedAt?: (updatedAt: string | null) => void;
  filter?: TaskRailFilterState;
}) {
  const [{ tasks, dependencies }, setSnapshot] = useState<ProjectTaskSnapshot>({ tasks: [], dependencies: [] });
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!projectId) {
      setSnapshot({ tasks: [], dependencies: [] });
      return;
    }
    let cancelled = false;
    setLoading(true);
    const params = new URLSearchParams({ project_id: projectId, include_dependencies: '1' });
    const source = new EventSource(`/api/tasks/stream?${params}`);
    source.onmessage = (event) => {
      if (cancelled) return;
      try {
        const next = JSON.parse(event.data) as ProjectTaskSnapshot;
        if (Array.isArray(next.tasks) && Array.isArray(next.dependencies)) setSnapshot(next);
        setLoading(false);
      } catch {
        setLoading(false);
      }
    };
    source.onerror = () => {
      if (!cancelled) setLoading(false);
    };
    return () => {
      cancelled = true;
      source.close();
    };
  }, [projectId]);

  useEffect(() => {
    if (!onSelectedUpdatedAt) return;
    const match = tasks.find((task) => task.id === selectedTaskId);
    onSelectedUpdatedAt(match?.updated_at ?? null);
  }, [tasks, selectedTaskId, onSelectedUpdatedAt]);

  const [expansion, setExpansion] = useState<Record<string, boolean>>({});
  useEffect(() => setExpansion({}), [projectId, selectedTaskId]);

  const filtered = filter
    ? tasks.filter((task) => taskPassesRailFilter(task, filter))
    : tasks.filter((task) => task.status !== 'cancelled');
  const sort = filter?.sort ?? 'priority_desc';
  const visible = sortTasksForRail(filtered, sort);
  const groupBy = filter?.groupBy === 'none' ? undefined : filter?.groupBy;
  const visibleById = new Map(visible.map((task) => [task.id, task]));
  const roots = visible.filter((task) => {
    const parent = task.parent_id ? visibleById.get(task.parent_id) : undefined;
    return !parent || (groupBy && taskGroupKey(task, groupBy) !== taskGroupKey(parent, groupBy));
  });
  const open = roots.filter((task) => task.status !== 'completed');
  const completed = roots.filter((task) => task.status === 'completed');
  const parentIdsByTask = new Map<string, Set<string>>();
  for (const task of visible) {
    parentIdsByTask.set(task.id, new Set(task.parent_id ? [task.parent_id] : []));
  }
  for (const { taskId, dependsOnId } of dependencies) {
    parentIdsByTask.get(taskId)?.add(dependsOnId);
  }
  const childrenByTask = new Map<string, Task[]>();
  for (const task of visible) {
    for (const parentId of parentIdsByTask.get(task.id) ?? []) {
      const children = childrenByTask.get(parentId);
      if (children) children.push(task);
      else childrenByTask.set(parentId, [task]);
    }
  }

  function renderTask(task: Task, ancestors: string[] = []) {
    const nested = ancestors.length > 0;
    const path = [...ancestors, task.id];
    const children = (childrenByTask.get(task.id) ?? []).filter((child) => !path.includes(child.id));
    const branch = children.length > 0;
    let waiting = 0;
    let containsSelection = false;
    if (branch) {
      const seen = new Set(path);
      const pending = [...children];
      while (pending.length > 0) {
        const child = pending.pop()!;
        if (seen.has(child.id)) continue;
        seen.add(child.id);
        if (child.status === 'waiting') waiting++;
        if (child.id === selectedTaskId) containsSelection = true;
        pending.push(...(childrenByTask.get(child.id) ?? []));
      }
    }
    const pathKey = JSON.stringify(path);
    const expanded = branch && (expansion[pathKey] ?? (selectedTaskId === task.id || containsSelection));
    const indicatorLabel = waiting > 0
      ? `${waiting} related task${waiting === 1 ? '' : 's'} waiting`
      : 'Has related tasks';
    return (
      <div key={task.id} className="task-item-wrap">
        <button
          type="button"
          className={`task-item${nested ? ' task-item-dependent' : ''}${task.status === 'completed' ? ' task-item-completed' : ''}`}
          data-task-id={task.id}
          aria-selected={selectedTaskId === task.id}
          onClick={() => onSelectTask(task)}
        >
          <TaskRailCardContent
            shortId={task.short_id}
            title={task.title}
            type={task.task_type}
            priority={task.priority}
            status={TASK_STATUS_LABELS[task.status]}
            statusBadge={badgeClass(task.status)}
          >
            {task.blocked ? <span className="badge badge-task-waiting">Blocked</span> : null}
          </TaskRailCardContent>
        </button>
        {branch ? (
          <button
            type="button"
            className={`task-blocks-indicator${waiting > 0 ? ' task-blocks-indicator-waiting' : ''}`}
            aria-expanded={expanded}
            aria-label={`${expanded ? 'Collapse' : 'Expand'} ${task.short_id}. ${indicatorLabel}`}
            onClick={() => setExpansion((prev) => ({ ...prev, [pathKey]: !expanded }))}
            title={indicatorLabel}
          />
        ) : null}
        {expanded ? (
          <div className="task-deps-rail" role="group" aria-label={`Tasks related to ${task.short_id}`}>
            {children.map((child) => renderTask(child, path))}
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <aside className="task-rail live-task-rail" aria-label="Tasks" aria-keyshortcuts="Alt+J Alt+K">
      <div className="task-list-scroll">
        {!projectId ? (
          <p className="tasks-empty">Create a project first.</p>
        ) : loading && tasks.length === 0 ? (
          <p className="tasks-empty">Loading tasks…</p>
        ) : visible.length === 0 ? (
          <p className="tasks-empty">No tasks yet.</p>
        ) : groupBy ? (
          <TaskGroupedList
            key={groupBy}
            groupBy={groupBy}
            tasks={visible}
            roots={roots}
            renderTask={(task) => renderTask(task)}
          />
        ) : (
          <>
            <div className="task-project-items">{open.map((task) => renderTask(task))}</div>
            {completed.length > 0 ? (
              <section className="task-project-group" aria-label="Completed tasks">
                <div className="task-project-head">
                  <span className="entity-label">Completed</span>
                </div>
                <div className="task-project-items">{completed.map((task) => renderTask(task))}</div>
              </section>
            ) : null}
          </>
        )}
      </div>
    </aside>
  );
}

type TaskDraftProps = {
  questionDrafts: QuestionDrafts;
  drafts: Map<string, { text: string; files: File[] }>;
  focusComment: boolean;
  onFocused: () => void;
};

export function LiveTaskDetail({
  drafts, questionDrafts, focusComment, onFocused,
  projectId,
  projects,
  taskId,
  composing,
  refreshKey,
  remoteUpdatedAt,
  onSelectTask,
  onChanged,
  onCreated,
  onCancelCreate,
}: TaskDraftProps & {
  projectId: string | null;
  projects: Project[];
  taskId: string | null;
  composing: boolean;
  refreshKey: number;
  remoteUpdatedAt: string | null;
  onSelectTask: (task: TaskReference) => void;
  onChanged: () => void;
  onCreated: (task: TaskReference) => void;
  onCancelCreate: () => void;
}) {
  const projectName = projects.find((project) => project.id === projectId)?.name ?? 'project';
  if (composing) {
    return (
      <CreateTaskForm
        projectId={projectId}
        projectName={projectName}
        onCreated={onCreated}
        onCancel={onCancelCreate}
      />
    );
  }
  if (!taskId) {
    return (
      <div className="empty-state" style={{ padding: 'var(--space-5)' }}>
        Select a task or create one.
      </div>
    );
  }
  return (
    <TaskEditor questionDrafts={questionDrafts} drafts={drafts} focusComment={focusComment} onFocused={onFocused}
      key={taskId}
      taskId={taskId}
      refreshKey={refreshKey}
      remoteUpdatedAt={remoteUpdatedAt}
      onSelectTask={onSelectTask}
      onChanged={onChanged}
    />
  );
}

function CreateTaskForm({
  projectId,
  projectName,
  onCreated,
  onCancel,
}: {
  projectId: string | null;
  projectName: string;
  onCreated: (task: TaskReference) => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<TaskStatus>('open');
  const [parent, setParent] = useState('');
  const [labels, setLabels] = useState<TaskLabelValues>({
    taskType: 'feature',
    priority: 'medium',
    category: '',
  });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const categorySuggestions = useProjectCategorySuggestions(projectId);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!projectId) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          project_id: projectId,
          title,
          description,
          status,
          task_type: labels.taskType,
          priority: labels.priority,
          category: labels.category.trim() || null,
          ...(parent.trim() ? { parent_id: parent.trim() } : {}),
        }),
      });
      if (!res.ok) throw new Error(await readError(res));
      const data = (await res.json()) as { task: Task };
      onCreated(data.task);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create task');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="task-detail-pane">
      <form className="task-editor" onSubmit={submit} onKeyDown={event => {
        if (event.key !== "Enter" || !event.ctrlKey || event.nativeEvent.isComposing) return;
        event.preventDefault();
        if (!event.repeat && !saving && projectId) event.currentTarget.requestSubmit();
      }}>
        <label className="form-field">
          <span className="form-label">Title</span>
          <input autoFocus className="form-input" value={title} onChange={(e) => setTitle(e.target.value)} required />
        </label>
        <TaskLabelCreateFields
          usePills
          value={labels}
          onChange={setLabels}
          categorySuggestions={categorySuggestions}
        >
          <label className="ta35-labels-field">
            <span className="form-label">Starting status</span>
            <select className="form-select form-select-compact" value={status}
              onChange={event => setStatus(event.target.value as TaskStatus)}>
              {STATUSES.map(item => <option key={item} value={item}>{TASK_STATUS_LABELS[item]}</option>)}
            </select>
          </label>
        </TaskLabelCreateFields>
        <label className="form-field">
          <span className="form-label">Description</span>
          <textarea
            className="form-textarea"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={6}
          />
        </label>
        <label className="form-field">
          <span className="form-label">Parent task</span>
          <input
            className="form-input"
            value={parent}
            onChange={(e) => setParent(e.target.value)}
            placeholder="Optional short id, e.g. TA-1"
          />
        </label>
        {error ? <p className="form-help">{error}</p> : null}
        <div className="task-editor-actions">
          <button type="submit" className="btn btn-primary" disabled={saving || !projectId}>
            Create task in {projectName}
          </button>
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}

function displayActor(actor: string): string {
  return actor;
}

function isMine(actor: string, displayName: string | null): boolean {
  if (!displayName) return false;
  return actor.trim().toLowerCase() === displayName.trim().toLowerCase();
}

const dependencySections = [
  { direction: 'blocked_by', label: 'Depends on', addLabel: 'Add prerequisite' },
  { direction: 'blocks', label: 'Blocks', addLabel: 'Add downstream task' },
] as const;
type DependencyDirection = (typeof dependencySections)[number]['direction'];

function DependencyPicker({
  task,
  direction,
  saving,
  onAdd,
  onCancel,
}: {
  task: TaskDetail;
  direction: DependencyDirection;
  saving: boolean;
  onAdd: (id: string) => void;
  onCancel: () => void;
}) {
  const [candidates, setCandidates] = useState<ApiTask[] | null | undefined>(undefined);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [selected, setSelected] = useState<ApiTask | null>(null);
  const resultsId = useId();
  const activeResultRef = useRef<HTMLLIElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let cancelled = false;
    void fetchTasksForProject(task.project_id).then((items) => {
      if (!cancelled) setCandidates(items);
    });
    return () => { cancelled = true; };
  }, [task.project_id]);

  const excluded = new Set([task.id, ...task[direction].map((link) => link.id)]);
  const search = query.trim().toLowerCase();
  const results = (candidates ?? []).filter((candidate) =>
    !excluded.has(candidate.id) && (
      candidate.short_id.toLowerCase().includes(search) || candidate.title.toLowerCase().includes(search)
    ),
  ).sort((left, right) =>
    Number(right.short_id.toLowerCase() === search) - Number(left.short_id.toLowerCase() === search),
  ).slice(0, 12);
  const choice = selected && !excluded.has(selected.id) ? selected : null;
  const activeResult = results[Math.min(activeIndex, results.length - 1)];

  useEffect(() => {
    if (choice) confirmRef.current?.focus();
    else inputRef.current?.focus();
  }, [choice]);

  useEffect(() => {
    activeResultRef.current?.scrollIntoView({ block: 'nearest' });
  }, [activeResult?.id]);

  return (
    <form
      className="task-view-detail-block task-dependency-picker"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !saving) {
          event.preventDefault();
          onCancel();
        }
      }}
      onSubmit={(event) => {
        event.preventDefault();
        if (choice) onAdd(choice.id);
        else if (activeResult) setSelected(activeResult);
      }}
    >
      {choice ? (
        <p className="form-help">
          {direction === 'blocked_by'
            ? <><strong>{task.short_id}</strong> depends on <strong>{choice.short_id}</strong></>
            : <><strong>{choice.short_id}</strong> depends on <strong>{task.short_id}</strong></>}
          {' · '}{choice.title}
        </p>
      ) : (
        <>
          <input
            ref={inputRef}
            className="form-input"
            role="combobox"
            aria-label="Find a task in this project"
            aria-autocomplete="list"
            aria-expanded={results.length > 0}
            aria-controls={resultsId}
            aria-activedescendant={activeResult ? `${resultsId}-${activeResult.id}` : undefined}
            autoComplete="off"
            placeholder="Search by task ID or title"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={(event) => {
              if (!results.length || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return;
              event.preventDefault();
              const index = results.indexOf(activeResult);
              const next = index + (event.key === 'ArrowDown' ? 1 : -1);
              setActiveIndex((next + results.length) % results.length);
            }}
          />
          <ul id={resultsId} className="task-dependency-results" role="listbox" aria-label="Matching tasks" hidden={!results.length}>
            {results.map((candidate) => (
              <li
                key={candidate.id}
                id={`${resultsId}-${candidate.id}`}
                ref={candidate === activeResult ? activeResultRef : undefined}
                role="option"
                aria-selected={candidate === activeResult}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => setSelected(candidate)}
              >
                <span>{candidate.short_id} · {candidate.title}</span>
                <span className={`badge ${badgeClass(candidate.status)}`}>{TASK_STATUS_LABELS[candidate.status]}</span>
              </li>
            ))}
          </ul>
          {!results.length ? (
            <p className="form-help" role="status">
              {candidates === undefined ? 'Loading tasks…' : candidates === null ? 'Could not load tasks.' : 'No matching tasks to link.'}
            </p>
          ) : null}
        </>
      )}
      <div className="task-dependency-actions">
        {choice ? (
          <>
            <button ref={confirmRef} type="submit" className="btn btn-primary btn-sm" disabled={saving}>
              {saving ? 'Adding…' : 'Add dependency'}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" disabled={saving} onClick={() => setSelected(null)}>
              Change task
            </button>
          </>
        ) : null}
        <button type="button" className="btn btn-ghost btn-sm" disabled={saving} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function TaskDependencies({
  task,
  onSelectTask,
  onChanged,
}: {
  task: TaskDetail;
  onSelectTask: (task: TaskReference) => void;
  onChanged: () => Promise<void>;
}) {
  const [picker, setPicker] = useState<DependencyDirection | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const addButtons = useRef<Partial<Record<DependencyDirection, HTMLButtonElement | null>>>({});

  function closePicker(direction: DependencyDirection) {
    setPicker(null);
    setError(null);
    addButtons.current[direction]?.focus();
  }

  async function save(direction: DependencyDirection, relatedId: string, method: 'POST' | 'DELETE') {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError(null);
    const [dependent, prerequisite] = direction === 'blocked_by' ? [task.id, relatedId] : [relatedId, task.id];
    const path = `/api/tasks/${encodeURIComponent(dependent)}/dependencies`;
    try {
      const res = method === 'POST'
        ? await fetch(path, {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ depends_on: prerequisite }),
        })
        : await fetch(`${path}?depends_on=${encodeURIComponent(prerequisite)}`, { method });
      if (!res.ok) throw new Error(await readError(res));
      await onChanged();
      closePicker(direction);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update the dependency.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <section className="task-view-detail-block" aria-label="Dependencies">
      <h3 className="form-label task-dependencies-heading">Dependencies</h3>
      {error ? <p className="form-help task-dependency-error" role="alert">{error}</p> : null}
      {dependencySections.map(({ direction, label, addLabel }) => {
        const links = task[direction];
        return (
          <div className="task-view-detail-block" key={direction}>
            <div className="task-view-detail-label-row">
              <span>{label}</span>
              <button
                ref={(button) => { addButtons.current[direction] = button; }}
                className="btn btn-ghost btn-sm"
                type="button"
                aria-expanded={picker === direction}
                onClick={() => {
                  if (savingRef.current) return;
                  setError(null);
                  setPicker((current) => current === direction ? null : direction);
                }}
              >
                {addLabel}
              </button>
            </div>
            {links.length ? (
              <ul className="task-view-statements task-dependency-links">
                {links.map((link) => (
                  <li key={link.id}>
                    <button type="button" className="task-view-blocker" onClick={() => onSelectTask(link)}>
                      {link.short_id} · {link.title}
                    </button>
                    <span className={`badge ${badgeClass(link.status)}`}>{TASK_STATUS_LABELS[link.status]}</span>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      aria-label={`Remove link to ${link.short_id}`}
                      disabled={saving}
                      onClick={() => void save(direction, link.id, 'DELETE')}
                    >
                      Remove link
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            {picker === direction ? (
              <DependencyPicker
                task={task}
                direction={direction}
                saving={saving}
                onAdd={(id) => void save(direction, id, 'POST')}
                onCancel={() => closePicker(direction)}
              />
            ) : null}
          </div>
        );
      })}
    </section>
  );
}

function useHeaderFit(enabled: boolean, taskId?: string) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const row = ref.current;
    if (!row || !enabled) return;
    const details = row.querySelector<HTMLElement>('.task-view-details-toggle')!;
    function fit() {
      if (!row) return;
      // Test the intrinsic single row before paint, even when currently wrapped.
      row.setAttribute('data-single-row', '');
      const right = row.getBoundingClientRect().right - parseFloat(getComputedStyle(row).paddingRight);
      row.toggleAttribute('data-single-row', details.getBoundingClientRect().right <= right + 0.5);
    }
    fit();
    const resize = new ResizeObserver(fit);
    resize.observe(row);
    const content = new MutationObserver(fit);
    content.observe(row, { childList: true, subtree: true, characterData: true });
    document.fonts.addEventListener('loadingdone', fit);
    return () => {
      resize.disconnect();
      content.disconnect();
      document.fonts.removeEventListener('loadingdone', fit);
      row.removeAttribute('data-single-row');
    };
  }, [enabled, taskId]);
  return ref;
}

function TaskEditor({
  drafts, questionDrafts, focusComment, onFocused,
  taskId,
  refreshKey,
  remoteUpdatedAt,
  onSelectTask,
  onChanged,
}: TaskDraftProps & {
  taskId: string;
  refreshKey: number;
  remoteUpdatedAt: string | null;
  onSelectTask: (task: TaskReference) => void;
  onChanged: () => void;
}) {
  const person = useSessionPerson();
  const [task, setTask] = useState<TaskDetail | null>(null);
  const [titleDraft, setTitleDraft] = useState<string | null>(null);
  const [briefDraft, setBriefDraft] = useState('');
  const [briefEditing, setBriefEditing] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [files, setFiles] = useState<File[]>(() => drafts.get(taskId)?.files ?? []);
  const picker = useRef<HTMLInputElement>(null);
  const headerDesign = useSearchParams().get('ta-85-design');
  const headerRef = useHeaderFit(headerDesign === 'H', task?.id);
  const reviewing = task?.status === 'review';
  const [comment, setComment] = useState(() => drafts.get(taskId)?.text ?? '');

  useEffect(() => {
    if (comment || files.length) drafts.set(taskId, { text: comment, files });
    else drafts.delete(taskId);
  }, [drafts, taskId, comment, files]);

  useEffect(() => {
    if (focusComment && task) {
      document.getElementById('live-task-comment')?.focus();
      onFocused();
    }
  }, [focusComment, task, onFocused]);
  const [commentBusy, setCommentBusy] = useState(false);
  const [decisionDraft, setDecisionDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const commentSubmittingRef = useRef(false);
  const restoreCommentFocus = useRef(false);
  useEffect(() => {
    if (commentBusy || !restoreCommentFocus.current) return;
    restoreCommentFocus.current = false;
    if (document.activeElement === document.body) {
      document.getElementById('live-task-comment')?.focus();
    }
  }, [commentBusy]);

  useEffect(() => {
    function focusOnEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.isComposing ||
          event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
          document.querySelector('dialog[open], [aria-modal="true"]')) return;
      const input = document.getElementById('live-task-comment');
      if (!input) return;
      const fromList = event.target instanceof Element && event.target.closest('.live-task-rail');
      // Observe Escape before list controls handle it, then let local dismissals finish.
      requestAnimationFrame(() => {
        if (fromList || !event.defaultPrevented) input.focus();
      });
    }
    window.addEventListener('keydown', focusOnEscape, true);
    return () => window.removeEventListener('keydown', focusOnEscape, true);
  }, []);
  const briefEditingRef = useRef(false);
  const activeTaskIdRef = useRef(taskId);
  const remoteUpdatedAtRef = useRef(remoteUpdatedAt);
  const loadedUpdatedAt = useRef<string | null>(null);
  const requestSeq = useRef(0);
  const readyRef = useRef(false);
  const loadTaskRef = useRef<(seq: number, resetUi: boolean) => Promise<void>>(async () => {});
  briefEditingRef.current = briefEditing;
  activeTaskIdRef.current = taskId;
  remoteUpdatedAtRef.current = remoteUpdatedAt;

  const applyTask = useCallback((next: TaskDetail, resetUi: boolean) => {
    setTask(next);
    loadedUpdatedAt.current = next.updated_at;
    setError(null);
    if (resetUi) {
      setBriefEditing(false);
      setDetailsOpen(false);
      setTitleDraft(null);
      setBriefDraft(next.description);
      return;
    }
    if (!briefEditingRef.current) setBriefDraft(next.description);
  }, []);

  const loadTask = useCallback(
    async (seq: number, resetUi: boolean) => {
      try {
        const res = await fetch(`/api/tasks/${encodeURIComponent(taskId)}`);
        if (!res.ok) throw new Error(await readError(res));
        const data = (await res.json()) as { task: TaskDetail };
        if (seq !== requestSeq.current) return;
        applyTask(data.task, resetUi);
        readyRef.current = true;
        const remote = remoteUpdatedAtRef.current;
        if (resetUi && remote && remote !== data.task.updated_at) {
          const follow = ++requestSeq.current;
          void loadTaskRef.current(follow, false);
        }
      } catch (err) {
        if (seq !== requestSeq.current) return;
        setError(err instanceof Error ? err.message : 'Failed to load task');
      }
    },
    [applyTask, taskId],
  );
  loadTaskRef.current = loadTask;

  useEffect(() => {
    readyRef.current = false;
    const seq = ++requestSeq.current;
    void loadTask(seq, true);
    return () => {
      requestSeq.current += 1;
    };
  }, [taskId, refreshKey, loadTask]);

  useEffect(() => {
    if (!remoteUpdatedAt || !readyRef.current) return;
    if (remoteUpdatedAt === loadedUpdatedAt.current) return;
    const seq = ++requestSeq.current;
    void loadTask(seq, false);
  }, [remoteUpdatedAt, taskId, loadTask]);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const snap = () => {
      el.scrollTop = el.scrollHeight;
    };
    snap();
    const frame = requestAnimationFrame(snap);
    return () => cancelAnimationFrame(frame);
  }, [task?.id, task?.activity.length]);

  async function patchTask(body: Record<string, string | null>) {
    setError(null);
    const res = await fetch(`/api/tasks/${encodeURIComponent(taskId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      setError(await readError(res));
      return false;
    }
    onChanged();
    return true;
  }

  async function patchLabels(next: TaskLabelValues) {
    await patchTask({
      task_type: next.taskType,
      priority: next.priority,
      category: next.category.trim() || null,
    });
  }

  async function updateBrief() {
    if (!task) return;
    const next = briefDraft.trim();
    setBriefEditing(false);
    if (next === task.description) return;
    const ok = await patchTask({ description: next });
    if (!ok) setBriefEditing(true);
  }

  function attach(list: FileList) {
    const added = Array.from(list);
    if (files.length + added.length > MAX_COMMENT_IMAGES) return setError('Attach up to six images.');
    if (added.some(file => !COMMENT_IMAGE_TYPES.includes(file.type) || file.size > MAX_IMAGE_BYTES)) {
      return setError('Choose JPEG, PNG or WebP images up to 10 MiB each.');
    }
    setError(null);
    setFiles([...files, ...added]);
  }

  function sendComment(event: FormEvent) {
    event.preventDefault();
    return postComment();
  }

  async function postComment(status?: 'ready' | 'merge') {
    if (commentSubmittingRef.current || (status !== 'merge' && !comment.trim() && !files.length)) return;
    commentSubmittingRef.current = true;
    setCommentBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.set('text', comment);
      files.forEach(file => form.append('image', file));
      const endpoint = status ? 'review?status=' + status : 'comments';
      const res = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/${endpoint}`, {
        method: 'POST',
        headers: {
          ...(!files.length && { 'Content-Type': 'application/json' }),
          ...(status && { 'X-Review-Version': String(task?.review_version) }),
        },
        body: files.length ? form : JSON.stringify({ text: comment }),
      });
      if (!res.ok) {
        setError(await readError(res));
        return;
      }
      restoreCommentFocus.current = true;
      drafts.delete(taskId);
      setFiles([]);
      setComment('');
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add comment');
    } finally {
      commentSubmittingRef.current = false;
      setCommentBusy(false);
    }
  }

  async function addDecision(event: FormEvent) {
    event.preventDefault();
    const choice = decisionDraft.trim();
    if (!choice) return;
    setError(null);
    const res = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/decisions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ choice }),
    });
    if (!res.ok) {
      setError(await readError(res));
      return;
    }
    setDecisionDraft('');
    onChanged();
  }

  async function removeDecision(decisionId: string) {
    setError(null);
    const res = await fetch(
      `/api/tasks/${encodeURIComponent(taskId)}/decisions?decision_id=${encodeURIComponent(decisionId)}`,
      { method: 'DELETE' },
    );
    if (!res.ok) {
      setError(await readError(res));
      return;
    }
    onChanged();
  }

  const categorySuggestions = useProjectCategorySuggestions(task?.project_id, refreshKey);

  if (!task) {
    return (
      <div className="empty-state" style={{ padding: 'var(--space-5)' }}>
        {error ?? 'Loading task…'}
      </div>
    );
  }

  const statusFirst = headerDesign === 'H' || headerDesign === 'F';
  const detailsButton = (
    <button
      type="button"
      className="task-view-details-toggle"
      aria-label="Details"
      aria-expanded={detailsOpen}
      onClick={() => setDetailsOpen((open) => !open)}
    >
      <span>Details</span>
    </button>
  );
  const headerOpen = detailsOpen || Boolean(error);

  const labelValues: TaskLabelValues = {
    taskType: task.task_type,
    priority: task.priority,
    category: task.category ?? '',
  };

  return (
    <div className="task-view" aria-label="Task detail">
      <header className={`task-view-head${headerOpen ? ' is-open' : ''} has-label-pills`}>
        <div className="task-view-top" ref={headerRef}>
          <div className="task-header-meta">
            <div className="task-view-heading">
              <TaskBackButton onBack={() => onSelectTask(task)} />
              <span className="entity-num">{task.short_id}</span>
              <h2 className="task-detail-title">{task.title}</h2>
            </div>
            <span className="task-view-inline-meta">{task.assignee || 'Unassigned'}</span>
            {task.blocked_by.length > 0 ? (
              <span className="task-view-inline-meta">
                Blocked by{' '}
                {task.blocked_by.map((dep, index) => (
                  <span key={dep.id}>
                    {index > 0 ? ', ' : null}
                    <button type="button" className="task-view-blocker" onClick={() => onSelectTask(dep)}>
                      {dep.short_id}
                    </button>
                  </span>
                ))}
              </span>
            ) : null}
          </div>
          <TaskLabelPills
            value={labelValues}
            onChange={patchLabels}
            categorySuggestions={categorySuggestions}
          />
          <span className="task-view-top-actions">
            {!statusFirst && detailsButton}
            <StatusShortcut
              afterStatus={statusFirst && detailsButton}
              statuses={STATUSES}
              status={task.status}
              save={async status => {
                try {
                  return await patchTask({ status });
                } catch {
                  setError('Could not update task status.');
                  return false;
                }
              }}
            />
          </span>
        </div>
        {detailsOpen ? (
          <div className="task-view-details">
            {titleDraft === null ? (
              <button className="btn btn-sm" onClick={() => setTitleDraft(task.title)}>Rename task</button>
            ) : (
              <form className="task-view-detail-label-row" onSubmit={async (event) => {
                event.preventDefault();
                if (titleDraft.trim() && await patchTask({ title: titleDraft.trim() })) setTitleDraft(null);
              }}>
                <input autoFocus aria-label="Task title" className="form-input" value={titleDraft}
                  onChange={event => setTitleDraft(event.target.value)}
                  onKeyDown={event => { if (event.key === 'Escape') setTitleDraft(null); }} />
                <button className="btn btn-primary btn-sm" disabled={!titleDraft.trim() || titleDraft.trim() === task.title}>Save</button>
                <button type="button" className="btn btn-sm" onClick={() => setTitleDraft(null)}>Cancel</button>
              </form>
            )}
            <div className="task-view-detail-block">
              <div className="task-view-detail-label-row">
                <span className="form-label">Brief</span>
                {briefEditing ? (
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => void updateBrief()}>
                    Update
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      setBriefDraft(task.description);
                      setBriefEditing(true);
                    }}
                  >
                    Edit
                  </button>
                )}
              </div>
              {briefEditing ? (
                <textarea
                  className="form-textarea"
                  rows={6}
                  aria-label="Brief"
                  value={briefDraft}
                  onChange={(event) => setBriefDraft(event.target.value)}
                />
              ) : (
                <div className="task-view-brief">{task.description || 'No brief yet.'}</div>
              )}
            </div>
            {task.id === taskId ? (
              <TaskDependencies
                key={task.id}
                task={task}
                onSelectTask={onSelectTask}
                onChanged={async () => {
                  if (activeTaskIdRef.current === task.id) {
                    await loadTaskRef.current(++requestSeq.current, false);
                  }
                }}
              />
            ) : null}
            <div className="task-view-detail-block">
              <span className="form-label">Decisions</span>
              <ul className="task-view-statements">
                {task.decisions.map((decision) => (
                  <li key={decision.id}>
                    <span>{decision.choice}</span>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => void removeDecision(decision.id)}
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
              <form className="task-view-statement-add" onSubmit={(event) => void addDecision(event)}>
                <input
                  className="form-input"
                  value={decisionDraft}
                  onChange={(event) => setDecisionDraft(event.target.value)}
                  placeholder="Decision"
                  aria-label="Decision"
                />
                <button type="submit" className="btn btn-ghost btn-sm">
                  Add
                </button>
              </form>
            </div>
          </div>
        ) : null}
        {error ? <p className="form-help task-view-error">{error}</p> : null}
      </header>
      <div className="task-view-feed task-view-sides">
        <div className="chat-scroll" ref={scrollRef}>
          {task.activity.map((item, index) => {
            const timestamp = <time dateTime={item.created_at}>{new Date(item.created_at).toLocaleString()}</time>;
            if (item.type === 'question_set') {
              return <div className="question-anchor" key={'request-' + item.request_id} id={'question-set-' + item.request_id}>
                <QuestionCard drafts={questionDrafts} taskId={task.id} request={item}
                  refresh={() => loadTaskRef.current(++requestSeq.current, false)} />
              </div>;
            }
            if (item.type === 'comment') {
              const request = item.request_id && task.activity.find(entry =>
                entry.type === 'question_set' && entry.request_id === item.request_id);
              const prompt = request && request.type === 'question_set'
                ? request.questions.find(q => q.id === item.question_id)?.title : null;
              return (
                <ChatMessage
                  key={`${item.created_at}-${index}`}
                  className={isMine(item.actor, person?.displayName ?? null) ? 'task-view-mine' : 'task-view-agent'}
                  images={item.images?.length ? <CommentImages images={item.images} /> : null}
                  header={<>{displayActor(item.actor)} · {timestamp}</>}
                >
                  {prompt && <div><strong>#{item.request_id} · {prompt}</strong></div>}
                  {item.text && <MarkdownMessage text={item.text} />}
                </ChatMessage>
              );
            }
            if (item.type === 'status_change') {
              return (
                <ChatMessage key={`${item.created_at}-${index}`}>
                  {timestamp} · {displayActor(item.actor)} moved <strong>{TASK_STATUS_LABELS[item.from]}</strong> →{' '}
                  <strong>{TASK_STATUS_LABELS[item.to]}</strong>
                </ChatMessage>
              );
            }
            return (
              <ChatMessage key={`${item.created_at}-${index}`}>
                {timestamp} · {displayActor(item.actor)} {item.summary}
                {item.detail ? (
                  <div
                    className={`task-view-action-detail${
                      item.summary === 'set the brief' || item.summary === 'updated the brief'
                        ? ' task-view-brief-detail'
                        : ''
                    }`}
                  >
                    {item.summary === 'set the brief' || item.summary === 'updated the brief' ? (
                      <MarkdownMessage text={item.detail} />
                    ) : (
                      item.detail
                    )}
                  </div>
                ) : null}
              </ChatMessage>
            );
          })}
        </div>
        <footer className="task-compose-footer" data-review={reviewing || undefined}>
          {!!task.open_questions?.length && <div className="open-questions">
            Open questions
            {task.open_questions.map(request => (
              <button key={request.request_id} type="button" className="btn btn-sm" title={request.title} onClick={() => {
                const card = document.getElementById('question-set-' + request.request_id);
                card?.scrollIntoView({ block: 'nearest' });
                card?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
              }}>{displayActor(request.actor)} #{request.request_id}</button>
            ))}
          </div>}
          <input type="file" hidden multiple ref={picker} accept={COMMENT_IMAGE_TYPES.join(',')}
            onChange={event => {
              if (event.target.files) attach(event.target.files);
              event.target.value = '';
            }}
          />
          {files.length > 0 && <div className="comment-tray">
            {files.map((file, i) => (
              <DraftImage key={i} file={file} busy={commentBusy}
                remove={() => setFiles(files.filter((_, index) => i !== index))} />
            ))}
          </div>}
          <ChatCommentComposer
            actions={reviewing ? (
              <ReviewActions key={task.review_version} comment={comment} busy={commentBusy} submit={postComment} />
            ) : undefined}
            attachments={{
              add: attach,
              count: files.length,
              button: <button className="btn btn-ghost" type="button" disabled={commentBusy}
                onClick={() => picker.current?.click()}>+ Images</button>,
            }}
            id="live-task-comment"
            value={comment}
            onChange={setComment}
            onSubmit={sendComment}
            busy={commentBusy}
          />
        </footer>
      </div>
    </div>
  );
}
