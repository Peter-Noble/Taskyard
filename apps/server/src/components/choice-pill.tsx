import React, { useLayoutEffect, useRef } from 'react';

// Anchor each task menu to its button, shifting only enough to keep it in the panel.
export function useTaskMenuPosition(open: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const menu = ref.current;
    const anchor = menu?.parentElement;
    const panel = anchor?.closest('.task-view-top');
    if (!open || !menu || !anchor || !panel) return;
    const place = () => {
      const available = panel.getBoundingClientRect().right - anchor.getBoundingClientRect().left;
      menu.style.left = Math.min(0, available - menu.offsetWidth - 4) + 'px';
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(panel);
    observer.observe(anchor);
    observer.observe(menu);
    return () => observer.disconnect();
  }, [open]);
  return ref;
}

type Choice<T> = { id: T; label: string; swatch: string };

export function ChoicePill<T extends string | null>({ name, tone, selected, options, trigger, onPick, highlighted }: {
  name: string;
  tone: string;
  selected: Choice<T>;
  options: Choice<T>[];
  trigger?: React.ComponentPropsWithRef<'button'>;
  onPick: (value: T) => void;
  highlighted?: T;
}) {
  const open = trigger?.['aria-expanded'] === true;
  const menuRef = useTaskMenuPosition(open);
  const className = `ta35-label-pill ${tone}${open ? ' is-open' : ''}`;
  const content = (choice: Choice<T>) => <>
    <span className={choice.swatch} aria-hidden="true" />
    {choice.label}
  </>;

  return <>
    {trigger ? (
      <button {...trigger} type="button" aria-haspopup="dialog" className={className}>
        {content(selected)}
      </button>
    ) : <span className={className}>{content(selected)}</span>}
    {open && <div ref={menuRef} className="ta35-label-popup" role="dialog" aria-label={`Change ${name}`}>
      <div className="ta35-label-popup-options">
        {options.map(option => (
          <button key={option.id ?? 'unset'} type="button"
            tabIndex={highlighted === undefined ? undefined : highlighted === option.id ? 0 : -1}
            aria-pressed={selected.id === option.id}
            className={`ta35-label-popup-option${selected.id === option.id ? ' is-selected' : ''}`}
            onClick={() => onPick(option.id)}>
            {content(option)}
          </button>
        ))}
      </div>
    </div>}
  </>;
}
