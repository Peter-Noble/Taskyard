'use client';

import { useEffect, useRef, type ReactNode } from 'react';

type DiscussionWorkspaceProps = {
  children: ReactNode;
  listLabel: string;
  detailOpen: boolean;
  onDetailChange: (open: boolean) => void;
};

export function DiscussionWorkspace({ children, listLabel, detailOpen, onDetailChange }: DiscussionWorkspaceProps) {
  const workspace = useRef<HTMLDivElement>(null);
  const previousDetailOpen = useRef(detailOpen);

  useEffect(() => {
    const detail = workspace.current?.querySelector<HTMLElement>('.discussion-panel');
    if (detailOpen && !previousDetailOpen.current && window.matchMedia('(max-width: 1023px)').matches) {
      detail?.focus({ preventScroll: true });
    }
    previousDetailOpen.current = detailOpen;
  }, [detailOpen]);

  return (
    <div ref={workspace} className="discussion-workspace" data-detail-open={detailOpen}>
      <div className="workspace-view-switcher" role="group" aria-label={`${listLabel} view`}>
        <button type="button" className="btn btn-ghost" aria-pressed={!detailOpen} onClick={() => onDetailChange(false)}>
          {listLabel}
        </button>
        <button type="button" className="btn btn-ghost" aria-pressed={detailOpen} onClick={() => onDetailChange(true)}>
          Detail
        </button>
      </div>
      {children}
    </div>
  );
}
