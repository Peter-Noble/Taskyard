'use client';

import { useState } from 'react';
import { TICKET_STATUSES, TICKET_TYPES, type TaskPriority, type Ticket, type TicketStatus, type TicketType } from '@taskyard/protocol';
import { RailFilterPopover } from '@/components/rail-filter';
import { TASK_PRIORITIES, taskPriorityLabel, taskPriorityTone, taskTypeMeta } from '@/lib/task-labels';
import { ticketStatuses } from '@/lib/ticket-labels';

const priorityOptions = [null, ...TASK_PRIORITIES.map(({ id }) => id)];

type TicketRailFilter = {
  types: TicketType[];
  priorities: Array<TaskPriority | null>;
  statuses: TicketStatus[];
};

export function defaultTicketRailFilter(): TicketRailFilter {
  return {
    types: [...TICKET_TYPES],
    priorities: [...priorityOptions],
    statuses: [...TICKET_STATUSES],
  };
}

export function ticketPassesRailFilter(ticket: Pick<Ticket, 'type' | 'priority' | 'status'>, filter: TicketRailFilter) {
  return filter.types.includes(ticket.type)
    && filter.priorities.includes(ticket.priority)
    && filter.statuses.includes(ticket.status);
}

function FilterOptions<T extends string | null>({ title, options, values, onChange }: {
  title: string;
  options: Array<{ id: T; label: string; swatch?: string }>;
  values: T[];
  onChange: (values: T[]) => void;
}) {
  return (
    <>
      <h3>{title}</h3>
      <div className="ta35-filter-options" role="group" aria-label={title}>
        {options.map(({ id, label, swatch }) => (
          <label key={id ?? 'unset'} className="ta35-filter-option">
            <input
              type="checkbox"
              checked={values.includes(id)}
              onChange={(event) => onChange(event.target.checked ? [...values, id] : values.filter((value) => value !== id))}
            />
            {swatch ? <span className={swatch} aria-hidden="true" /> : null}
            {label}
          </label>
        ))}
      </div>
    </>
  );
}

export function TicketRailFilterButton({ value, onChange }: {
  value: TicketRailFilter;
  onChange: (next: TicketRailFilter) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const activeCount = TICKET_TYPES.length - value.types.length
    + priorityOptions.length - value.priorities.length
    + TICKET_STATUSES.length - value.statuses.length;
  const hasChanges = (['types', 'priorities', 'statuses'] as const).some((key) => {
    const current = new Set<TicketType | TaskPriority | TicketStatus | null>(value[key]);
    return draft[key].length !== current.size || draft[key].some((entry) => !current.has(entry));
  });

  return (
    <RailFilterPopover
      label="Filter tickets"
      open={open}
      activeCount={activeCount}
      onToggle={() => {
        setDraft(value);
        setOpen(!open);
      }}
      footer={(
        <footer className="ta35-filter-popover-actions">
          <button type="button" className="btn btn-ghost btn-sm ta35-filter-clear" onClick={() => {
            const next = defaultTicketRailFilter();
            setDraft(next);
            onChange(next);
          }}>
            Clear
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(false)}>
            Cancel
          </button>
          <button
            type="button"
            className={`btn btn-sm ta35-filter-apply${hasChanges ? ' ta35-filter-apply--changed' : ''}`}
            onClick={() => {
              onChange(draft);
              setOpen(false);
            }}
          >
            Apply
          </button>
        </footer>
      )}
    >
      <FilterOptions
        title="Status"
        options={TICKET_STATUSES.map((id) => ({ id, label: ticketStatuses[id].label }))}
        values={draft.statuses}
        onChange={(statuses) => setDraft({ ...draft, statuses })}
      />
      <FilterOptions
        title="Type"
        options={TICKET_TYPES.map((id) => {
          const { label, swatch } = taskTypeMeta(id);
          return { id, label, swatch: `ta35-type-swatch ${swatch}` };
        })}
        values={draft.types}
        onChange={(types) => setDraft({ ...draft, types })}
      />
      <FilterOptions
        title="Priority"
        options={priorityOptions.map((id) => ({
          id,
          label: taskPriorityLabel(id),
          swatch: `ta35-priority-swatch ${taskPriorityTone(id)}`,
        }))}
        values={draft.priorities}
        onChange={(priorities) => setDraft({ ...draft, priorities })}
      />
    </RailFilterPopover>
  );
}
