import { SearchPalette } from './search-dialog';
import { useEffect, useRef, useState } from 'react';
import type { Project, TaskStatus } from '@taskyard/protocol';
import { ChoicePill } from './choice-pill';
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

export function StatusShortcut({ statuses, status, save, afterStatus }: {
  afterStatus?: React.ReactNode;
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

  const choice = (id: TaskStatus) => ({
    id, label: TASK_STATUS_LABELS[id], swatch: 'status-swatch status-' + id,
  });
  const menu = useRef<HTMLSpanElement>(null);
  const previous = useRef<HTMLElement | null>(null);

  function open(value: TaskStatus) {
    previous.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setHighlight(value);
  }

  function close() {
    setHighlight(null);
    previous.current?.focus();
  }

  useEffect(() => {
    if (highlight) menu.current?.querySelector<HTMLButtonElement>('[tabindex="0"]')?.focus();
  }, [highlight]);

  useEffect(() => {
    let timer: number | undefined;
    function cancel() {
      window.clearTimeout(timer);
      timer = undefined;
    }
    function down(event: KeyboardEvent) {
      if (timer !== undefined && event.code !== 'KeyR') {
        cancel();
        if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          event.preventDefault();
          const step = event.key === 'ArrowUp' ? -1 : 1;
          open(statuses[statuses.indexOf('ready') + step] ?? 'ready');
        } else if (event.key === 'Escape') {
          event.preventDefault();
        }
        return;
      }
      if (!shortcut(event) || event.code !== 'KeyR') return;
      event.preventDefault();
      if (event.repeat || pending.current || highlight) return;
      timer = window.setTimeout(() => {
        timer = undefined;
        open('ready');
      }, 300);
    }
    function up(event: KeyboardEvent) {
      if (timer === undefined || event.code !== 'KeyR') return;
      cancel();
      void commit('ready', status);
    }
    document.addEventListener('keydown', down);
    document.addEventListener('keyup', up);
    window.addEventListener('blur', cancel);
    return () => {
      cancel();
      document.removeEventListener('keydown', down);
      document.removeEventListener('keyup', up);
      window.removeEventListener('blur', cancel);
    };
  }, [status, statuses, highlight]);

  return <>
    <span className="ta35-label-pill-wrap task-status-menu" ref={menu}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setHighlight(null);
      }}
      onKeyDown={event => {
        if (event.key === 'Escape' && highlight) {
          event.preventDefault();
          close();
        } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          event.preventDefault();
          if (!highlight) return open(status);
          const index = statuses.indexOf(highlight) + (event.key === 'ArrowUp' ? -1 : 1);
          setHighlight(statuses[index] ?? highlight);
        }
      }}>
      <ChoicePill name="status" tone={'status-pill status-' + status}
        selected={choice(status)} options={statuses.map(choice)} highlighted={highlight ?? undefined}
        trigger={{
          'aria-label': `Status: ${TASK_STATUS_LABELS[status]}`,
          'aria-expanded': !!highlight,
          'aria-keyshortcuts': 'Alt+R',
          title: 'Alt+R for Ready, hold to choose a status',
          onClick(event) {
            event.currentTarget.focus();
            if (highlight) setHighlight(null);
            else open(status);
          },
        }}
        onPick={item => {
          close();
          void commit(item, status);
        }} />
    </span>
    {afterStatus}
    {undo && status === undo.after && <button type="button" className="btn btn-sm"
      onClick={() => void commit(undo.before)}>Undo status</button>}
  </>;
}
