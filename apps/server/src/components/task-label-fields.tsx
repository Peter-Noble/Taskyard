'use client';

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { TaskPriority, TaskType } from '@taskyard/protocol';
import {
  TASK_PRIORITIES,
  TASK_TYPES,
  taskPriorityLabel,
  taskPriorityTone,
  taskTypeMeta,
} from '@/lib/task-labels';

export type TaskLabelValues<Priority extends TaskPriority | null = TaskPriority> = {
  taskType: TaskType;
  priority: Priority;
  category: string;
};

type PillEditor = 'type' | 'priority' | 'category' | null;

const SUGGESTION_LIMIT = 8;

function TypeSwatch({ typeId }: { typeId: TaskType }) {
  return <span className={`ta35-type-swatch ${taskTypeMeta(typeId).swatch}`} aria-hidden="true" />;
}

function PrioritySwatch({ priority }: { priority: TaskPriority | null }) {
  return (
    <span className={`ta35-priority-swatch ${taskPriorityTone(priority)}`} aria-hidden="true" />
  );
}

function CategoryInput({
  id,
  value,
  onChange,
  suggestions,
  autoFocus = false,
  onSubmit,
}: {
  id: string;
  value: string;
  onChange: (next: string) => void;
  suggestions: string[];
  autoFocus?: boolean;
  /** Called with the text to commit (highlighted suggestion or current input). */
  onSubmit?: (next: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [highlight, setHighlight] = useState(-1);
  const [focused, setFocused] = useState(false);
  const listId = `${id}-suggestions`;

  useEffect(() => {
    if (!autoFocus) return;
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [autoFocus]);

  const filtered = useMemo(() => {
    const q = value.trim().toLowerCase();
    const list = !q ? suggestions : suggestions.filter((item) => item.toLowerCase().includes(q));
    return list.slice(0, SUGGESTION_LIMIT);
  }, [suggestions, value]);
  const showSuggestions = focused && filtered.length > 0;

  useEffect(() => {
    setHighlight(-1);
  }, [value, filtered.length]);

  function pick(item: string) {
    onChange(item);
    onSubmit?.(item);
  }

  function submitCurrent() {
    if (highlight >= 0 && filtered[highlight]) {
      pick(filtered[highlight]!);
      return;
    }
    onSubmit?.(value);
  }

  return (
    <div className="ta35-category-input">
      <input
        ref={inputRef}
        id={id}
        className="form-input form-input-compact ta35-labels-control"
        role="combobox"
        aria-autocomplete="list"
        aria-controls={listId}
        aria-expanded={showSuggestions}
        aria-activedescendant={highlight >= 0 ? `${listId}-${highlight}` : undefined}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          setHighlight(-1);
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            if (filtered.length === 0) return;
            event.preventDefault();
            setHighlight((prev) => (prev + 1) % filtered.length);
            return;
          }
          if (event.key === 'ArrowUp') {
            if (filtered.length === 0) return;
            event.preventDefault();
            setHighlight((prev) => (prev <= 0 ? filtered.length - 1 : prev - 1));
            return;
          }
          if (event.key === 'Enter') {
            event.preventDefault();
            submitCurrent();
          }
        }}
        placeholder="e.g. Performance"
        autoComplete="off"
      />
      {showSuggestions ? (
        <div id={listId} className="ta35-category-suggest" role="listbox" aria-label="Category suggestions">
          {filtered.map((item, index) => (
            <button
              key={item}
              id={`${listId}-${index}`}
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={index === highlight}
              className={`ta35-label-popup-option${index === highlight ? ' is-selected' : ''}`}
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setHighlight(index)}
              onClick={() => pick(item)}
            >
              {item}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Create-form row — D-008 layout C. */
export function TaskLabelCreateFields<Priority extends TaskPriority | null>({
  value,
  onChange,
  categorySuggestions = [],
  allowedTypes,
  showPriority = true,
  usePills = false,
  children,
  showCategory = true,
  allowUnsetPriority = false,
}: {
  value: TaskLabelValues<Priority>;
  onChange: (next: TaskLabelValues<Priority>) => void;
  categorySuggestions?: string[];
  allowedTypes?: readonly TaskType[];
  showPriority?: boolean;
  usePills?: boolean;
  children?: React.ReactNode;
  showCategory?: boolean;
  allowUnsetPriority?: boolean;
}) {
  const categoryId = useId();
  return (
    <div className="ta35-labels-row ta35-labels-a">
      {usePills && showPriority ? (
        <TaskLabelPills value={value} onChange={onChange} allowedTypes={allowedTypes}
          showFieldLabels showCategory={false} allowUnsetPriority={allowUnsetPriority} />
      ) : (
        <>
          <label className="ta35-labels-field">
            <span className="form-label">Type</span>
            <span className="ta35-labels-select-wrap">
              <TypeSwatch typeId={value.taskType} />
              <select
                className="form-select form-select-compact ta35-labels-control"
                aria-label="Type"
                value={value.taskType}
                onChange={(event) => onChange({ ...value, taskType: event.target.value as TaskType })}
              >
                {TASK_TYPES.filter((t) => !allowedTypes || allowedTypes.includes(t.id)).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </span>
          </label>
          {showPriority ? (
            <label className="ta35-labels-field">
              <span className="form-label">Priority</span>
              <span className="ta35-labels-select-wrap">
                <PrioritySwatch priority={value.priority} />
                <select
                  className="form-select form-select-compact ta35-labels-control"
                  aria-label="Priority"
                  value={value.priority ?? ''}
                  onChange={(event) => onChange({ ...value, priority: (event.target.value || null) as Priority })}
                >
                  {[...TASK_PRIORITIES].reverse().map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                  {allowUnsetPriority ? <option value="">No priority</option> : null}
                </select>
              </span>
            </label>
          ) : null}
        </>
      )}
      {showCategory ? (
        <label className="ta35-labels-field ta35-labels-field-grow">
          <span className="form-label">Category</span>
          <CategoryInput
            id={categoryId}
            value={value.category}
            onChange={(category) => onChange({ ...value, category })}
            suggestions={categorySuggestions}
          />
        </label>
      ) : null}
      {children}
    </div>
  );
}

/** Header pills with edit popups — D-008. */
export function TaskLabelPills<Priority extends TaskPriority | null>({
  value,
  onChange,
  categorySuggestions = [],
  disabled = false,
  allowedTypes,
  showCategory = true,
  showFieldLabels = false,
  label = 'Task labels',
  allowUnsetPriority = false,
}: {
  value: TaskLabelValues<Priority>;
  onChange?: (next: TaskLabelValues<Priority>) => void | Promise<void>;
  categorySuggestions?: string[];
  disabled?: boolean;
  allowedTypes?: readonly TaskType[];
  showCategory?: boolean;
  showFieldLabels?: boolean;
  label?: string;
  allowUnsetPriority?: boolean;
}) {
  const fieldId = useId();
  const typeTrigger = useRef<HTMLButtonElement>(null);
  const priorityTrigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState<PillEditor>(null);
  const [categoryDraft, setCategoryDraft] = useState(value.category);
  const categoryDraftRef = useRef(categoryDraft);
  const valueRef = useRef(value);
  const onChangeRef = useRef(onChange);
  const openRef = useRef(open);
  const rootRef = useRef<HTMLDivElement>(null);
  const categoryId = useId();
  const type = taskTypeMeta(value.taskType);
  const priorityTone = value.priority === null ? 'ta35-label-pill-muted' : taskPriorityTone(value.priority);
  categoryDraftRef.current = categoryDraft;
  valueRef.current = value;
  onChangeRef.current = onChange;
  openRef.current = open;

  useEffect(() => {
    if (open !== 'category') setCategoryDraft(value.category);
  }, [value.category, open]);

  function commitCategory() {
    const draft = categoryDraftRef.current;
    const current = valueRef.current;
    if (draft.trim() === current.category.trim()) return;
    void onChangeRef.current?.({ ...current, category: draft });
  }

  useEffect(() => {
    if (!open) return;
    if (open === 'priority' || open === 'type') {
      rootRef.current?.querySelector<HTMLButtonElement>('.ta35-label-popup-option.is-selected')?.focus();
    }
    function onPointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        if (openRef.current === 'category') commitCategory();
        setOpen(null);
      }
    }
    function onKey(event: KeyboardEvent) {
      if ((open === 'priority' || open === 'type') && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
        const options = Array.from(rootRef.current?.querySelectorAll<HTMLButtonElement>('.ta35-label-popup-option') ?? []);
        const index = options.findIndex(option => option === document.activeElement);
        if (index < 0) return;
        event.preventDefault();
        options[index + (event.key === 'ArrowUp' ? -1 : 1)]?.focus();
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        if (openRef.current === 'category') setCategoryDraft(valueRef.current.category);
        if (openRef.current === 'type') typeTrigger.current?.focus();
        if (openRef.current === 'priority') priorityTrigger.current?.focus();
        setOpen(null);
      }
    }
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  function toggle(next: PillEditor) {
    if (disabled) return;
    setOpen((prev) => {
      if (prev === 'category' && next !== 'category') commitCategory();
      if (next === 'category') setCategoryDraft(valueRef.current.category);
      return prev === next ? null : next;
    });
  }

  function closeOnExit(event: React.FocusEvent<HTMLSpanElement>) {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(null);
  }

  const types = TASK_TYPES.filter(t => !allowedTypes || allowedTypes.includes(t.id));
  const priorities = [...TASK_PRIORITIES].reverse();
  const Pill = onChange ? 'button' : 'span';
  function pillProps(editor: 'type' | 'priority') {
    if (!onChange) return {};
    return {
      type: 'button' as const,
      ref: editor === 'type' ? typeTrigger : priorityTrigger,
      'aria-expanded': open === editor,
      'aria-haspopup': 'dialog' as const,
      disabled,
      onClick: () => toggle(editor),
      onKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
        if (!showFieldLabels || open || event.altKey || event.ctrlKey || event.metaKey ||
            (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
        event.preventDefault();
        const step = event.key === 'ArrowUp' ? -1 : 1;
        if (editor === 'type') {
          const next = types[types.findIndex(t => t.id === value.taskType) + step];
          if (next) void onChange({ ...value, taskType: next.id });
        } else {
          const choices: (TaskPriority | null)[] = priorities.map(p => p.id);
          if (allowUnsetPriority) choices.push(null);
          const next = choices[choices.indexOf(value.priority) + step];
          if (next !== undefined) void onChange({ ...value, priority: next as Priority });
        }
      },
    };
  }

  return (
    <div className="ta35-labels-pills" aria-label={label} ref={rootRef}>
      <span onBlur={open === 'type' ? closeOnExit : undefined}
        className={showFieldLabels ? 'ta35-label-pill-wrap ta35-labels-field' : 'ta35-label-pill-wrap'}>
        {showFieldLabels && <label className="form-label" htmlFor={fieldId + '-type'}>Type</label>}
        <Pill
          id={showFieldLabels ? fieldId + '-type' : undefined}
          aria-label={showFieldLabels ? `Type ${type.label}` : undefined}
          {...pillProps('type')}
          className={`ta35-label-pill ta35-label-pill-type ${type.swatch}${open === 'type' ? ' is-open' : ''}`}
        >
          <TypeSwatch typeId={value.taskType} />
          {type.label}
        </Pill>
        {onChange && open === 'type' ? (
          <div className="ta35-label-popup" role="dialog" aria-label="Change type">
            <div className="ta35-label-popup-options">
              {types.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={`ta35-label-popup-option${value.taskType === t.id ? ' is-selected' : ''}`}
                  onClick={() => {
                    void onChange({ ...value, taskType: t.id });
                    typeTrigger.current?.focus();
                    setOpen(null);
                  }}
                >
                  <span className={`ta35-type-swatch ${t.swatch}`} />
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </span>

      <span onBlur={open === 'priority' ? closeOnExit : undefined}
        className={showFieldLabels ? 'ta35-label-pill-wrap ta35-labels-field' : 'ta35-label-pill-wrap'}>
        {showFieldLabels && <label className="form-label" htmlFor={fieldId + '-priority'}>Priority</label>}
        <Pill
          id={showFieldLabels ? fieldId + '-priority' : undefined}
          aria-label={showFieldLabels ? `Priority ${taskPriorityLabel(value.priority)}` : undefined}
          {...pillProps('priority')}
          className={`ta35-label-pill ta35-label-pill-priority ${priorityTone}${open === 'priority' ? ' is-open' : ''}`}
        >
          <PrioritySwatch priority={value.priority} />
          {taskPriorityLabel(value.priority)}
        </Pill>
        {onChange && open === 'priority' ? (
          <div className="ta35-label-popup" role="dialog" aria-label="Change priority">
            <div className="ta35-label-popup-options">
              {priorities.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`ta35-label-popup-option${value.priority === p.id ? ' is-selected' : ''}`}
                  onClick={() => {
                    void onChange({ ...value, priority: p.id as Priority });
                    priorityTrigger.current?.focus();
                    setOpen(null);
                  }}
                >
                  <span className={`ta35-priority-swatch ${p.tone}`} aria-hidden="true" />
                  {p.label}
                </button>
              ))}
              {allowUnsetPriority ? (
                <button
                  type="button"
                  className={`ta35-label-popup-option${value.priority === null ? ' is-selected' : ''}`}
                  onClick={() => {
                    void onChange({ ...value, priority: null as Priority });
                    priorityTrigger.current?.focus();
                    setOpen(null);
                  }}
                >
                  <PrioritySwatch priority={null} />
                  {taskPriorityLabel(null)}
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </span>

      {showCategory && onChange ? (
        <span className="ta35-label-pill-wrap">
          <button
            type="button"
            className={`ta35-label-pill${value.category.trim() ? '' : ' ta35-label-pill-muted'}${open === 'category' ? ' is-open' : ''}`}
            aria-expanded={open === 'category'}
            aria-haspopup="dialog"
            disabled={disabled}
            onClick={() => toggle('category')}
          >
            {value.category.trim() || 'No category'}
          </button>
          {open === 'category' ? (
            <div className="ta35-label-popup ta35-label-popup-category" role="dialog" aria-label="Change category">
              <label className="ta35-labels-field">
                <span className="form-label">Category</span>
                <CategoryInput
                  id={categoryId}
                  value={categoryDraft}
                  onChange={setCategoryDraft}
                  suggestions={categorySuggestions}
                  autoFocus
                  onSubmit={(next) => {
                    categoryDraftRef.current = next;
                    setCategoryDraft(next);
                    const current = valueRef.current;
                    if (next.trim() !== current.category.trim()) {
                      void onChangeRef.current?.({ ...current, category: next });
                    }
                    setOpen(null);
                  }}
                />
              </label>
              <div className="ta35-label-popup-actions">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    setCategoryDraft('');
                    void onChange({ ...value, category: '' });
                  }}
                >
                  Clear
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    commitCategory();
                    setOpen(null);
                  }}
                >
                  Done
                </button>
              </div>
            </div>
          ) : null}
        </span>
      ) : null}
    </div>
  );
}
