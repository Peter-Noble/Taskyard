'use client';

import { useEffect, useRef, type ReactNode } from 'react';

type DiscussionWorkspaceProps = {
  children: ReactNode;
  detailOpen: boolean;
};

export function DiscussionWorkspace({ children, detailOpen }: DiscussionWorkspaceProps) {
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
      {children}
    </div>
  );
}
