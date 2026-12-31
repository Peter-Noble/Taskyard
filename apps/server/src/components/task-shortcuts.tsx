import { SearchPalette } from './search-dialog';
import { useEffect, useRef, useState } from 'react';
import type { Project, TaskStatus } from '@taskyard/protocol';
import { TASK_STATUS_LABELS } from '@/lib/task-labels';

function shortcut(event: KeyboardEvent) {
  return event.altKey && !event.ctrlKey && !event.shiftKey && !event.metaKey &&
    !event.isComposing && !event.defaultPrevented &&
    !document.querySelector('dialog[open], [aria-modal="true"]');
}

export function TaskShortcuts({ projects, onProject, onNew, onNavigate }: {
  projects: Project[];
  onProject: (id: string) => void;
  onNew: () => void;
  onNavigate: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const lastRow = useRef<HTMLButtonElement | null>(null);
  const [query, setQuery] = useState('');

  const matches = projects.filter(p => p.name.toLowerCase().includes(query.trim().toLowerCase()));

  useEffect(() => {
    function down(event: KeyboardEvent) {
      if (!shortcut(event) || !['KeyJ', 'KeyK', 'KeyN', 'KeyP'].includes(event.code)) return;
      event.preventDefault();
      if (event.repeat) return;
      if (event.code === 'KeyP') {
        setQuery('');
        setOpen(true);
        return;
      }
      if (event.code === 'KeyN') {
        onNew();
        return;
      }
      // Follow rendered order, including group order and expanded dependencies.
      const rows = Array.from(document.querySelectorAll<HTMLButtonElement>('.live-task-rail [data-task-id]'))
        .filter(row => row.getClientRects().length);
      // A dependency may appear under several parents. Continue from the occurrence we visited.
      const previous = lastRow.current;
      const current = previous?.getAttribute('aria-selected') === 'true' && rows.includes(previous)
        ? rows.indexOf(previous)
        : rows.findIndex(row => row.getAttribute('aria-selected') === 'true');
      const delta = event.code === 'KeyJ' ? 1 : -1;
      let target = current < 0 ? (delta > 0 ? 0 : rows.length - 1) : current + delta;
      while (rows[target]?.getAttribute('aria-selected') === 'true') target += delta;
      const next = rows[target];
      if (!next?.dataset.taskId) return;
      lastRow.current = next;
      onNavigate(next.dataset.taskId);
      next.scrollIntoView({ block: 'nearest' });
      next.click();
    }
    document.addEventListener('keydown', down);
    return () => document.removeEventListener('keydown', down);
  }, [onNew, onNavigate]);

  if (!open) return null;
  return (
    <SearchPalette label="Switch project" heading="Project search" placeholder="Find project…"
      query={query} onQuery={setQuery} results={matches} onClose={() => setOpen(false)}
      onSelect={project => { setOpen(false); onProject(project.id); }}
      message={!matches.length && <p className="search-status">No matching projects</p>}
      renderResult={project => <strong className="task-item-title">{project.name}</strong>}
    />
  );
}

export function StatusShortcut({ statuses, status, save }: {
  statuses: TaskStatus[];
  status: TaskStatus;
  save: (next: TaskStatus) => Promise<boolean>;
}) {
  const [highlight, setHighlight] = useState<TaskStatus | null>(null);
  const [undo, setUndo] = useState<{ before: TaskStatus; after: TaskStatus } | null>(null);
  const pending = useRef(false);
  const saveRef = useRef(save);
  useEffect(() => { saveRef.current = save; }, [save]);

  async function commit(next: TaskStatus, before?: TaskStatus) {
    if (pending.current || next === before) return;
    pending.current = true;
    try {
      if (await saveRef.current(next)) setUndo(before ? { before, after: next } : null);
    } finally {
      pending.current = false;
    }
  }

  useEffect(() => {
    setHighlight(null);
    let timer: number | undefined;
    let selected = statuses.indexOf('ready');
    function cancel() {
      window.clearTimeout(timer);
      timer = undefined;
      setHighlight(null);
    }
    function down(event: KeyboardEvent) {
      if (timer !== undefined) {
        if (event.key === 'Escape') {
          event.preventDefault();
          cancel();
        } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          event.preventDefault();
          selected = Math.max(0, Math.min(statuses.length - 1, selected + (event.key === 'ArrowUp' ? -1 : 1)));
          setHighlight(statuses[selected]!);
        } else if (event.code !== 'KeyR') cancel();
        return;
      }
      if (!shortcut(event) || event.code !== 'KeyR') return;
      event.preventDefault();
      if (event.repeat || pending.current) return;
      selected = statuses.indexOf('ready');
      timer = window.setTimeout(() => setHighlight(statuses[selected]!), 300);
    }
    function up(event: KeyboardEvent) {
      if (timer === undefined || event.code !== 'KeyR') return;
      cancel();
      void commit(statuses[selected]!, status);
    }
    document.addEventListener('keydown', down);
    document.addEventListener('keyup', up);
    window.addEventListener('blur', cancel);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('keydown', down);
      document.removeEventListener('keyup', up);
      window.removeEventListener('blur', cancel);
    };
  }, [status, statuses]);

  return <>
    {highlight && <div className="task-status-options" role="listbox" aria-label="Release R to apply">
      <small>Release R to apply · Esc to cancel</small>
      {statuses.map(item => <div role="option" aria-selected={highlight === item} key={item}>
        {TASK_STATUS_LABELS[item]}
      </div>)}
    </div>}
    {undo && status === undo.after && <button type="button" className="btn btn-sm"
      onClick={() => void commit(undo.before)}>Undo status</button>}
  </>;
}
