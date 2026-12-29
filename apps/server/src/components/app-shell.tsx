'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import Image from 'next/image';
import { useId, useRef, useState } from 'react';
import { useSessionPerson } from '@/components/providers';
import { useCollections } from '@/components/collection-provider';
import { useJsonFetch } from '@/lib/hooks/use-json-fetch';

type AppShellProps = {
  children: React.ReactNode;
  pageTitle?: string;
  actions?: React.ReactNode;
};

function ThemeToggle() {
  function toggle() {
    const root = document.documentElement;
    const theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
    root.dataset.theme = theme;
    document.cookie = `ty-theme=${theme}; Path=/; Max-Age=31536000; SameSite=Lax`;
  }

  return (
    <button type="button" className="theme-toggle" onClick={toggle} title="Toggle light and dark mode">
      <span className="theme-moon">
        <span className="visually-hidden">Switch to dark mode</span>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M21 13A9 9 0 0 1 11 3a9 9 0 1 0 10 10Z" />
        </svg>
      </span>
      <span className="theme-sun">
        <span className="visually-hidden">Switch to light mode</span>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" />
        </svg>
      </span>
    </button>
  );
}

function TicketStatusIndicators() {
  const { data, error } = useJsonFetch<{ hasTriage: boolean; hasOpen: boolean }>('/api/tickets/status-summary');
  if (!data || error) return null;
  const status = data.hasTriage
    ? 'tickets waiting for triage and open tickets'
    : data.hasOpen ? 'open tickets' : 'no open tickets';
  return (
    <>
      <span className="task-item-swatches ticket-status-indicators" aria-hidden="true">
        <span className={`ta35-priority-swatch ${data.hasTriage ? 'priority-critical' : 'priority-unset'}`} />
        <span className={`ta35-priority-swatch ${data.hasOpen ? 'priority-high' : 'priority-unset'}`} />
      </span>
      <span className="visually-hidden">, {status}</span>
    </>
  );
}

export function AppShell({ children, pageTitle, actions }: AppShellProps) {
  const pathname = usePathname();
  const navId = useId();
  const pagesButton = useRef<HTMLButtonElement>(null);
  const [pagesOpen, setPagesOpen] = useState(false);
  const person = useSessionPerson();
  const { collections, activeId, select } = useCollections();
  const internalAccess = person?.internalAccess === true;
  const showWorkspaceControls = internalAccess && pathname !== '/tickets';

  const tickets = { href: '/tickets', label: 'Tickets' };
  const nav = internalAccess ? [
    { href: '/overview', label: 'Overview' },
    { href: '/dashboard', label: 'Dashboard' },
    tickets,
    ...(person?.canCreateProject ? [{ href: '/machines', label: 'Machines' }] : []),
    { href: '/projects', label: 'Projects' },
    { href: '/ideas', label: 'Ideas' },
    ...(person?.canCreateProject ? [{ href: '/people', label: 'People' }] : []),
    { href: '/auto', label: 'Auto' },
    { href: '/install', label: 'Install' },
  ] : [tickets];
  const currentPageName = pageTitle
    ?? nav.find((item) => item.href === pathname)?.label
    ?? (pathname === '/account' ? 'Account' : 'Pages');

  return (
    <div className="app-shell">
      <header className="top-header">
        <Link href={internalAccess ? '/overview' : '/tickets'} className="header-brand" aria-label="Taskyard">
          <span className="brand-mark">
            <Image src="/brand-logo-cutout.png" alt="" width={28} height={28} />
          </span>
          <span className="brand-name">Taskyard</span>
        </Link>
        <div
          className="header-pages"
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setPagesOpen(false);
          }}
          onKeyDown={(event) => {
            if (pagesOpen && event.key === 'Escape') {
              event.preventDefault();
              setPagesOpen(false);
              pagesButton.current?.focus();
            }
          }}
        >
          <button
            ref={pagesButton}
            type="button"
            className="btn btn-ghost header-pages-button"
            aria-expanded={pagesOpen}
            aria-controls={navId}
            onClick={(event) => {
              event.currentTarget.focus();
              setPagesOpen((open) => !open);
            }}
          >
            <span className="header-page-label">{currentPageName}</span>
            <span aria-hidden="true">▾</span>
          </button>
          <nav id={navId} className="header-nav" aria-label="Main">
            {nav.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                aria-current={pathname === item.href ? 'page' : undefined}
                onClick={() => {
                  if (pagesOpen) pagesButton.current?.focus();
                  setPagesOpen(false);
                }}
              >
                {item.label}
                {internalAccess && item.href === tickets.href ? <TicketStatusIndicators /> : null}
              </Link>
            ))}
          </nav>
        </div>
        <span className="header-spacer" aria-hidden="true" />
        {pageTitle ? <p className="page-title">{pageTitle}</p> : null}
        <div className="header-actions">
          {actions}
          {showWorkspaceControls ? (
            <select
              className="form-select collection-switcher"
              aria-label="Collection"
              value={activeId ?? ''}
              onChange={(event) => select(event.target.value || null)}
            >
              <option value="">All</option>
              {collections.map((collection) => (
                <option key={collection.id} value={collection.id}>
                  {collection.name}
                </option>
              ))}
            </select>
          ) : null}
          <ThemeToggle />
          {person ? (
            <Link
              href="/account"
              className="user-session"
              aria-label={`Signed in as ${person.displayName}`}
            >
              <Image src="/user-avatar.svg" alt="" width={32} height={32} />
              <span className="user-session-name">{person.displayName}</span>
            </Link>
          ) : null}
        </div>
      </header>
      <main className="main">{children}</main>
    </div>
  );
}
