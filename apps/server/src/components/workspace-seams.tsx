'use client';

import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import {
  DEFAULT_PANEL_VISIBILITY,
  writePanelVisibility,
  type PanelVisibility,
} from '@/lib/panel-visibility';

// Match the workspace layout breakpoint in taskyard.css.
const COMPACT_WORKSPACE = '(max-width: 1023px)';

function subscribeToCompactLayout(onChange: () => void) {
  const media = window.matchMedia(COMPACT_WORKSPACE);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

const TaskListContext = createContext<{ visible: boolean; reveal: () => void } | null>(null);

export function TaskBackButton({ onBack }: { onBack: () => void }) {
  const list = useContext(TaskListContext);
  if (!list || list.visible) return null;
  return (
    <button type="button" className="task-back" aria-label="Back to tasks" onClick={() => {
      list.reveal();
      onBack();
    }}>
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none"
        stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M13.5 8h-11M7 3.5 2.5 8 7 12.5" />
      </svg>
    </button>
  );
}

type WorkspaceSeamsProps = {
  initialPanels?: PanelVisibility;
  detailOpen: boolean;
  taskHead: ReactNode;
  taskBody: ReactNode;
  streamHead: ReactNode;
  streamBody: ReactNode;
  threadHead: ReactNode;
  threadBody: ReactNode;
  workers: ReactNode;
};

function OpenRail({
  side,
  head,
  body,
  onHide,
}: {
  side: 'tasks' | 'threads';
  head: ReactNode;
  body: ReactNode;
  onHide: () => void;
}) {
  const label = side === 'tasks' ? 'Hide tasks' : 'Hide threads';
  return (
    <div className={`workspace-rail-wrap workspace-rail-${side}`}>
      <div className="workspace-rail">
        <div className="workspace-slot-head">{head}</div>
        <div className="workspace-slot-body">{body}</div>
      </div>
      <button
        type="button"
        className={`workspace-seam workspace-seam-${side === 'tasks' ? 'right' : 'left'}`}
        aria-label={label}
        onClick={onHide}
      >
        {side === 'tasks' ? '‹' : '›'}
      </button>
    </div>
  );
}

export function WorkspaceSeams({
  initialPanels = DEFAULT_PANEL_VISIBILITY,
  detailOpen,
  taskHead,
  taskBody,
  streamHead,
  streamBody,
  threadHead,
  threadBody,
  workers,
}: WorkspaceSeamsProps) {
  const [open, setOpen] = useState(initialPanels);
  const compact = useSyncExternalStore(
    subscribeToCompactLayout,
    () => window.matchMedia(COMPACT_WORKSPACE).matches,
    () => false,
  );
  const detail = useRef<HTMLElement>(null);
  const previousDetailOpen = useRef(detailOpen);

  useEffect(() => {
    if (compact && detailOpen && !previousDetailOpen.current) {
      detail.current?.focus({ preventScroll: true });
    }
    previousDetailOpen.current = detailOpen;
  }, [compact, detailOpen]);

  function toggle(key: keyof PanelVisibility) {
    const next = { ...open, [key]: !open[key] };
    setOpen(next);
    writePanelVisibility(next);
  }

  return (
    <div className="workspace-seams" data-detail-open={detailOpen}>
      <div className="workspace-seams-columns">
        {open.tasks || compact ? (
          <OpenRail side="tasks" head={taskHead} body={taskBody} onHide={() => toggle('tasks')} />
        ) : (
          <button type="button" className="workspace-strip workspace-strip-left" onClick={() => toggle('tasks')}>
            Tasks
          </button>
        )}
        <section ref={detail} className="workspace-center" aria-label="Dashboard detail" tabIndex={-1}>
          {streamHead ? <div className="workspace-slot-head">{streamHead}</div> : null}
          <TaskListContext.Provider value={{
            visible: compact ? !detailOpen : open.tasks,
            reveal: () => { if (!compact && !open.tasks) toggle('tasks'); },
          }}>
            <div className="workspace-slot-body">{streamBody}</div>
          </TaskListContext.Provider>
        </section>
        {open.threads ? (
          <OpenRail side="threads" head={threadHead} body={threadBody} onHide={() => toggle('threads')} />
        ) : (
          <button type="button" className="workspace-strip workspace-strip-right" onClick={() => toggle('threads')}>
            Threads
          </button>
        )}
      </div>
      {open.workers ? (
        <div className="workspace-workers">
          <button
            type="button"
            className="workspace-seam workspace-seam-top"
            aria-label="Hide workers"
            onClick={() => toggle('workers')}
          >
            ▾
          </button>
          {workers}
        </div>
      ) : (
        <button type="button" className="workspace-strip workspace-strip-bottom" onClick={() => toggle('workers')}>
          Workers
        </button>
      )}
    </div>
  );
}
