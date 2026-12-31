import React from 'react';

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
    {open && <div className="ta35-label-popup" role="dialog" aria-label={`Change ${name}`}>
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
