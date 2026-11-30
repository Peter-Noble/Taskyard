import type { TaskPriority, TaskType } from '@taskyard/protocol';
import type { ReactNode } from 'react';
import { taskPriorityLabel, taskPriorityTone, taskTypeMeta } from '@/lib/task-labels';

export function TaskRailCardContent({ shortId, title, type, priority, status, statusBadge, children }: {
  shortId: string;
  title: string;
  type: TaskType;
  priority: TaskPriority | null;
  status: string;
  statusBadge: string;
  children?: ReactNode;
}) {
  const typeMeta = taskTypeMeta(type);
  return (
    <div className="task-item-row">
      <div className="task-item-id-col" title={priority === null ? typeMeta.label : `${typeMeta.label} · ${taskPriorityLabel(priority)}`}>
        <span className="entity-num">{shortId}</span>
        <span className="task-item-swatches">
          <span className={`ta35-type-swatch ${typeMeta.swatch}`} aria-hidden="true" />
          {priority !== null ? (
            <span className={`ta35-priority-swatch ${taskPriorityTone(priority)}`} aria-hidden="true" />
          ) : null}
        </span>
      </div>
      <div className="task-item-main">
        <h3 className="task-item-title">{title}</h3>
        <div className="task-item-badges">
          <span className={`badge ${statusBadge}`}>
            <span className="badge-dot" />
            {status}
          </span>
          {children}
        </div>
      </div>
    </div>
  );
}
