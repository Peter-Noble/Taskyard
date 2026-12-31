'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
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
  const [activeIndex, setActiveIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const activeResultRef = useRef<HTMLButtonElement>(null);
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
        openSearch();
      }
    }
    document.addEventListener('keydown', handleShortcut);
    return () => document.removeEventListener('keydown', handleShortcut);
  }, [disabled, openSearch]);

  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    if (!open || !query.trim()) {
      setResults([]);
      setActiveIndex(0);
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
        setActiveIndex(0);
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

  useEffect(() => {
    activeResultRef.current?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  function selectResult(result: SearchResult) {
    onSelect(result);
    setOpen(false);
    triggerRef.current?.focus();
  }

  function handleInputKey(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeSearch();
    } else if (event.key === 'ArrowDown' && results.length > 0) {
      event.preventDefault();
      setActiveIndex((index) => (index + 1) % results.length);
    } else if (event.key === 'ArrowUp' && results.length > 0) {
      event.preventDefault();
      setActiveIndex((index) => (index - 1 + results.length) % results.length);
    } else if (event.key === 'Enter' && results[activeIndex]) {
      event.preventDefault();
      selectResult(results[activeIndex]);
    }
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
      {open ? (
        <div className="search-overlay" role="presentation" onClick={closeSearch}>
          <section
            className="search-dialog"
            role="dialog"
            aria-modal="true"
            aria-label={`Search ${entityLabel}`}
            onClick={(event) => event.stopPropagation()}
          >
            <header className="search-head">
              <div className="search-heading">
                <span className="search-eyebrow">{copy.heading}</span>
                <span className="search-scope-name">{searchAll || !scopeId ? allScopeLabel : scopeLabel}</span>
              </div>
              <div className="search-input-row">
                <svg viewBox="0 0 20 20" aria-hidden="true">
                  <circle cx="8.5" cy="8.5" r="5.25" />
                  <path d="m12.5 12.5 4 4" />
                </svg>
                <input
                  ref={inputRef}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={handleInputKey}
                  placeholder={copy.placeholder}
                  aria-label={`Search ${entityLabel}`}
                  aria-controls="search-results"
                  aria-activedescendant={results[activeIndex] ? `search-result-${activeIndex}` : undefined}
                  autoComplete="off"
                  spellCheck={false}
                />
                <button type="button" className="search-close" onClick={closeSearch}>Esc</button>
              </div>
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
            </header>

            <div className="search-body">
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
              <div className="search-results" id="search-results" role="listbox" aria-label="Search results">
                {results.map((result, index) => {
                  const status = result.type === 'ticket'
                    ? ticketStatuses[result.status]
                    : STATUS_BADGES[result.status];
                  return (
                    <button
                      key={`${result.type}-${result.id}`}
                      ref={index === activeIndex ? activeResultRef : undefined}
                      id={`search-result-${index}`}
                      type="button"
                      role="option"
                      aria-selected={index === activeIndex}
                      className={`search-result task-item${result.status === 'completed' ? ' task-item-completed' : ''}`}
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={() => selectResult(result)}
                    >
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
                    </button>
                  );
                })}
              </div>
            </div>

            <footer className="search-footer">
              <span><kbd>↑</kbd><kbd>↓</kbd> Navigate <kbd>↵</kbd> Open</span>
            </footer>
          </section>
        </div>
      ) : null}
    </>
  );
}
