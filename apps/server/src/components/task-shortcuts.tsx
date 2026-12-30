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
  const dialog = useRef<HTMLDialogElement>(null);
  const lastRow = useRef<HTMLButtonElement | null>(null);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const matches = projects.filter(p => p.name.toLowerCase().includes(query.trim().toLowerCase()));

  useEffect(() => {
    function down(event: KeyboardEvent) {
      if (!shortcut(event) || !['KeyJ', 'KeyK', 'KeyN', 'KeyP'].includes(event.code)) return;
      event.preventDefault();
      if (event.repeat) return;
      if (event.code === 'KeyP') {
        setQuery('');
        setIndex(0);
        dialog.current?.showModal();
        dialog.current?.querySelector('input')?.focus();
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

  function choose(project: Project) {
    dialog.current?.close();
    onProject(project.id);
  }

  return (
    <dialog ref={dialog} className="task-project-picker" aria-label="Switch project">
      <input className="form-input" placeholder="Find project…" aria-label="Find project"
        value={query} onChange={event => { setQuery(event.target.value); setIndex(0); }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Enter' && matches[index]) choose(matches[index]);
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
          event.preventDefault();
          setIndex(Math.max(0, Math.min(matches.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1))));
        }} />
      {!matches.length && <p>No matching projects</p>}
      {matches.map((project, i) => (
        <button key={project.id} className={'btn ' + (index === i ? 'btn-primary' : '')}
          ref={node => { if (node && index === i && dialog.current?.open) node.scrollIntoView({ block: 'nearest' }); }}
          onClick={() => choose(project)}>{project.name}</button>
      ))}
    </dialog>
  );
}

export function StatusShortcut({ statuses, status, save, badgeClass }: {
  badgeClass: (value: TaskStatus) => string;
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
    if (highlight) menu.current?.querySelector<HTMLButtonElement>('.is-selected')?.focus();
  }, [highlight]);

  useEffect(() => {
    let timer: number | undefined;
    function cancel() {
      window.clearTimeout(timer);
      timer = undefined;
    }
    function down(event: KeyboardEvent) {
      if (timer !== undefined && event.key === 'Escape') {
        event.preventDefault();
        cancel();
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
  }, [status, highlight]);

  return <>
    {undo && status === undo.after && <button type="button" className="btn btn-sm"
      onClick={() => void commit(undo.before)}>Undo status</button>}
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
      <button type="button" className={`ta35-label-pill status-pill ${badgeClass(status)}`}
        aria-label={`Status: ${TASK_STATUS_LABELS[status]}`} aria-expanded={!!highlight}
        aria-haspopup="dialog" aria-keyshortcuts="Alt+R" title="Alt+R for Ready, hold to choose a status"
        onClick={event => {
          event.currentTarget.focus();
          if (highlight) setHighlight(null);
          else open(status);
        }}>
        <span className="status-dot" />{TASK_STATUS_LABELS[status]}
      </button>
      {highlight && <div className="ta35-label-popup" role="dialog" aria-label="Change status">
        <div className="ta35-label-popup-options">
          {statuses.map(item => <button type="button" key={item} tabIndex={highlight === item ? 0 : -1}
            className={`ta35-label-popup-option${highlight === item ? ' is-selected' : ''}`}
            onClick={() => {
              close();
              void commit(item, status);
            }}>
            <span className={`status-dot ${badgeClass(item)}`} />{TASK_STATUS_LABELS[item]}
          </button>)}
        </div>
      </div>}
    </span>
  </>;
}
