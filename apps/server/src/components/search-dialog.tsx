'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { SearchResponse, SearchResult, SearchResultType } from '@taskyard/protocol';
import { ticketStatuses } from '@/lib/ticket-labels';

type InternalSearchStatus = Exclude<SearchResult, { type: 'ticket' }>['status'];

const STATUS_BADGES: Record<InternalSearchStatus, { badge: string; label: string }> = {
  open: { badge: 'badge-task-open', label: 'Open' },
  backlog: { badge: 'badge-task-backlog', label: 'Backlog' },
  ready: { badge: 'badge-agent-ready', label: 'Ready for agent' },
  in_progress: { badge: 'badge-task-progress', label: 'In progress' },
  review: { badge: 'badge-task-review', label: 'Ready to review' },
  merge: { badge: 'badge-task-merge', label: 'Ready to merge' },
  waiting: { badge: 'badge-task-waiting', label: 'Waiting for user' },
  completed: { badge: 'badge-task-done', label: 'Completed' },
  cancelled: { badge: 'badge-task-backlog', label: 'Cancelled' },
  active: { badge: 'badge-task-ready', label: 'Active' },
  archived: { badge: 'badge-task-backlog', label: 'Archived' },
  promoted: { badge: 'badge-task-done', label: 'Promoted' },
};

const SEARCH_COPY = {
  task: {
    heading: 'Task search',
    placeholder: 'Search titles, briefs, comments, decisions…',
    includes: 'Results include completed tasks.',
  },
  idea: {
    heading: 'Idea search',
    placeholder: 'Search titles, briefs, and comments…',
    includes: 'Results include archived ideas.',
  },
  ticket: {
    heading: 'Ticket search',
    placeholder: 'Search titles, descriptions, and comments…',
    includes: 'Results include closed tickets.',
  },
} satisfies Record<SearchResultType, { heading: string; placeholder: string; includes: string }>;

type SearchDialogProps = {
  entity: SearchResultType;
  scopeId: string | null;
  scopeLabel: string;
  disabled?: boolean;
  onSelect: (result: SearchResult) => void;
};

// D-013 — search scope is page-local; no app-wide current-project state is introduced.
// D-015 — the selected UI is the centered command palette, with no alternate layouts.
// D-016 — the palette uses extended fading frame lines and a low-opacity backdrop.
export function SearchDialog({
  entity,
  scopeId,
  scopeLabel,
  disabled = false,
  onSelect,
}: SearchDialogProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [searchAll, setSearchAll] = useState(!scopeId);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const entityLabel = `${entity}s`;
  const copy = SEARCH_COPY[entity];
  const narrowScopeLabel = entity === 'idea' ? 'This collection' : 'This project';
  const allScopeLabel = entity === 'idea' ? 'All collections' : 'All projects';

  const openSearch = useCallback(() => {
    if (disabled || open) return;
    previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setQuery('');
    setSearchAll(!scopeId);
    setError(null);
    setOpen(true);
  }, [disabled, scopeId, open]);

  const closeSearch = useCallback(() => {
    setOpen(false);
    const previous = previousFocus.current;
    if (previous?.isConnected && previous !== document.body) previous.focus({ preventScroll: true });
    else triggerRef.current?.focus();
  }, []);

  useEffect(() => {
    function handleShortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'p') {
        if (disabled) return;
        event.preventDefault();
        if (document.querySelector('[aria-modal="true"],dialog[open]')) return;
        openSearch();
      }
    }
    document.addEventListener('keydown', handleShortcut);
    return () => document.removeEventListener('keydown', handleShortcut);
  }, [disabled, openSearch]);

  useEffect(() => {
    if (!open || !query.trim()) {
      setResults([]);
      setLoading(false);
      setError(null);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError(null);
      const params = new URLSearchParams({ q: query.trim(), type: entity, limit: '20' });
      if (entity !== 'idea') {
        if (searchAll || !scopeId) params.set('all_projects', '1');
        else params.set('project_id', scopeId);
      } else if (!searchAll && scopeId) {
        params.set('collection_id', scopeId);
      }
      try {
        const res = await fetch(`/api/search?${params.toString()}`, {
          signal: controller.signal,
        });
        const data = (await res.json()) as SearchResponse & { error?: string };
        if (controller.signal.aborted) return;
        if (!res.ok) throw new Error(data.error || `Search failed (${res.status})`);
        setResults(data.results);
        setLoading(false);
      } catch (err) {
        if (controller.signal.aborted) return;
        setResults([]);
        setError(err instanceof Error ? err.message : 'Search failed');
        setLoading(false);
      }
    }, 220);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [entity, open, query, scopeId, searchAll]);

  function selectResult(result: SearchResult) {
    onSelect(result);
    setOpen(false);
    triggerRef.current?.focus();
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="search-trigger"
        onClick={openSearch}
        disabled={disabled}
        aria-label={`Search ${entityLabel}`}
      >
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <circle cx="8.5" cy="8.5" r="5.25" />
          <path d="m12.5 12.5 4 4" />
        </svg>
        <span>Search</span>
        <kbd>Ctrl P</kbd>
      </button>
      {open && <SearchPalette
        label={`Search ${entityLabel}`} heading={copy.heading}
        subtitle={searchAll || !scopeId ? allScopeLabel : scopeLabel}
        placeholder={copy.placeholder} query={query} onQuery={setQuery}
        results={results} selectionKey={results} onSelect={selectResult} onClose={closeSearch}
        completed={result => result.status === 'completed'}
        scopes={
          <div className="search-scopes" aria-label="Search scope">
            {scopeId ? (
              <>
                <button
                  type="button"
                  className={!searchAll ? 'is-active' : undefined}
                  onClick={() => setSearchAll(false)}
                >
                  {narrowScopeLabel}
                </button>
                <button
                  type="button"
                  className={searchAll ? 'is-active' : undefined}
                  onClick={() => setSearchAll(true)}
                >
                  {allScopeLabel}
                </button>
              </>
            ) : (
              <span>{allScopeLabel}</span>
            )}
          </div>
        }
        message={<>
          {!query.trim() ? (
            <div className="search-empty">
              <strong>Find {entityLabel} by word, prefix, or ID.</strong>
              <span>{copy.includes}</span>
            </div>
          ) : null}
          {loading ? <p className="search-status">Searching…</p> : null}
          {error ? <p className="search-status is-error">{error}</p> : null}
          {!loading && !error && query.trim() && results.length === 0 ? (
            <p className="search-status">No {entityLabel} match “{query.trim()}”.</p>
          ) : null}
        </>}
        renderResult={result => {
          const status = result.type === 'ticket'
            ? ticketStatuses[result.status]
            : STATUS_BADGES[result.status];
          return (
            <span className="task-item-row">
              <span className="task-item-id-col">
                <span className="entity-num">{result.short_id}</span>
              </span>
              <span className="task-item-main">
                <span className="task-item-title-row">
                  <strong className="task-item-title">{result.title}</strong>
                </span>
                <span className="task-item-badges">
                  <span className={`badge ${status.badge}`}>
                    <span className="badge-dot" />
                    {status.label}
                  </span>
                </span>
                <span className="search-result-snippet">
                  {result.snippet.map((part, partIndex) => part.match ? (
                    <mark key={partIndex}>{part.text}</mark>
                  ) : (
                    <span key={partIndex}>{part.text}</span>
                  ))}
                </span>
                <span className="search-result-meta">
                  {result.type === 'idea' ? 'Idea' : result.project_name}
                  <span aria-hidden="true">↵</span>
                </span>
              </span>
            </span>
          );
        }}
      />}
    </>
  );
}


type PaletteProps<T> = {
  label: string;
  heading: string;
  subtitle?: string;
  placeholder: string;
  query: string;
  onQuery: (query: string) => void;
  results: T[];
  selectionKey?: T[];
  onSelect: (result: T) => void;
  onClose: () => void;
  completed?: (result: T) => boolean;
  scopes?: React.ReactNode;
  message?: React.ReactNode;
  renderResult: (result: T) => React.ReactNode;
};

export function SearchPalette<T extends { id: string }>({
  label, heading, subtitle, placeholder, query, onQuery, results, onSelect, onClose,
  completed, scopes, message, renderResult, selectionKey,
}: PaletteProps<T>) {
  const [index, setIndex] = useState(0);
  useLayoutEffect(() => setIndex(0), [selectionKey]);
  const active = index < results.length ? index : 0;
  const selected = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    node.querySelector('input')?.focus();
    return () => node.close();
  }, []);

  useEffect(() => {
    selected.current?.scrollIntoView({ block: 'nearest' });
  }, [active, results.length]);

  return (
    <dialog ref={dialog} className="search-overlay" aria-label={label}
      onCancel={onClose} onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="search-dialog">
        <header className="search-head">
          <div className="search-heading">
            <span className="search-eyebrow">{heading}</span>
            {subtitle && <span className="search-scope-name">{subtitle}</span>}
          </div>
          <div className="search-input-row">
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <circle cx="8.5" cy="8.5" r="5.25" />
              <path d="m12.5 12.5 4 4" />
            </svg>
            <input role="combobox" aria-expanded="true" aria-label={label} aria-controls="search-results"
              aria-activedescendant={results[active] ? `search-result-${active}` : undefined}
              value={query} placeholder={placeholder} autoComplete="off" spellCheck={false}
              onChange={event => { onQuery(event.target.value); setIndex(0); }}
              onKeyDown={event => {
                if (event.nativeEvent.isComposing || !results.length) return;
                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                  event.preventDefault();
                  setIndex((active + (event.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length);
                } else if (event.key === 'Enter' && results[active]) {
                  event.preventDefault();
                  onSelect(results[active]);
                }
              }} />
            <button type="button" className="search-close" onClick={onClose}>Esc</button>
          </div>
          {scopes}
        </header>
        <div className="search-body">
          {message}
          <div className="search-results" id="search-results" role="listbox" aria-label="Search results">
            {results.map((result, i) => (
              <button type="button" key={result.id} id={`search-result-${i}`} role="option"
                ref={i === active ? selected : undefined} aria-selected={i === active}
                className={`search-result task-item${completed?.(result) ? ' task-item-completed' : ''}`}
                onMouseMove={() => setIndex(i)} onClick={() => onSelect(result)}>
                {renderResult(result)}
              </button>
            ))}
          </div>
        </div>
        <footer className="search-footer">
          <span><kbd>↑</kbd><kbd>↓</kbd> Navigate <kbd>↵</kbd> Open</span>
        </footer>
      </section>
    </dialog>
  );
}
