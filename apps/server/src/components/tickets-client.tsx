'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { TICKET_STATUSES, TICKET_TYPES, type Ticket, type TicketDetail, type TicketProject, type TicketStatus } from '@taskyard/protocol';
import { AppShell } from '@/components/app-shell';
import { ChatCommentComposer, ChatMessage } from '@/components/chat-message';
import { MarkdownMessage } from '@/components/markdown-message';
import { useSessionPerson } from '@/components/providers';
import { TaskLabelPills } from '@/components/task-label-fields';
import { useJsonFetch } from '@/lib/hooks/use-json-fetch';
import { TASK_PRIORITIES, taskTypeMeta } from '@/lib/task-labels';
import { ticketsHref } from '@/lib/ticket-url';

const statuses: Record<TicketStatus, { label: string; badge: string }> = {
  open: { label: 'Open', badge: 'badge-task-ready' },
  planned: { label: 'Planned', badge: 'badge-task-progress' },
  closed: { label: 'Closed', badge: 'badge-task-done' },
};

async function saveTicket(url: string, method: 'POST' | 'PATCH', input?: object) {
  const res = await fetch(url, {
    method,
    ...(input ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) } : {}),
  });
  const data = await res.json() as { ticket?: TicketDetail; error?: string };
  if (!res.ok || !data.ticket) throw new Error(data.error || 'Could not save the ticket.');
  return data.ticket;
}

export function TicketsClient({ projects }: { projects: TicketProject[] }) {
  const params = useSearchParams();
  const projectId = params.get('project');
  const ticketId = params.get('ticket');
  const project = projects.find((item) => item.id === projectId);
  return (
    <AppShell>
      <TicketWorkspace key={projectId} projects={projects} project={project} ticketId={ticketId} />
    </AppShell>
  );
}

function TicketWorkspace({ projects, project, ticketId }: {
  projects: TicketProject[];
  project?: TicketProject;
  ticketId: string | null;
}) {
  const [creating, setCreating] = useState(false);
  const { data, loading, error, refresh } = useJsonFetch<{ tickets: Ticket[] }>(
    '/api/tickets?project_id=' + encodeURIComponent(project?.id ?? ''),
    5000,
    Boolean(project),
  );
  const firstTicketId = data?.tickets[0]?.id;
  useEffect(() => {
    if (!project || !firstTicketId || ticketId) return;
    const current = new URLSearchParams(window.location.search);
    if (current.get('project') === project.id && !current.has('ticket')) {
      window.history.replaceState(null, '', ticketsHref(project.id, firstTicketId));
    }
  }, [project, firstTicketId, ticketId]);

  function selectTicket(projectId: string, nextTicketId?: string) {
    const href = ticketsHref(projectId, nextTicketId);
    if (href !== window.location.pathname + window.location.search) {
      window.history.pushState(null, '', href);
    }
  }

  return (
    <>
      <div className="discussion-workspace tickets-workspace">
        <aside className="discussion-rail" aria-label="Project tickets">
          <header className="panel-head task-rail-head discussion-rail-head">
            <span className="task-rail-head-label">Tickets</span>
            {projects.length ? (
              <div className="task-rail-project-wrap">
                <select
                  className="form-select task-rail-project"
                  aria-label="Project"
                  value={project?.id ?? ''}
                  onChange={(event) => selectTicket(event.target.value)}
                >
                  {!project ? <option value="" disabled>Choose project</option> : null}
                  {projects.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
                </select>
              </div>
            ) : null}
            <button type="button" className="btn btn-primary btn-rail-new" disabled={!project} onClick={() => setCreating(true)}>
              New ticket
            </button>
          </header>
          <div className="discussion-rail-body">
            {error ? <p className="empty-state" role="alert">Could not load tickets.</p> : loading ? (
              <p className="empty-state">Loading tickets…</p>
            ) : project && !data?.tickets.length ? <p className="empty-state">No tickets yet.</p> : null}
            {!error && project && data?.tickets.length ? (
              <ul className="discussion-list">
                {data.tickets.map((ticket) => (
                  <li key={ticket.id}>
                    <Link
                      href={ticketsHref(project.id, ticket.id)}
                      prefetch={false}
                      className={ticketId === ticket.id ? 'is-selected' : undefined}
                      aria-current={ticketId === ticket.id ? 'page' : undefined}
                      onNavigate={(event) => {
                        event.preventDefault();
                        selectTicket(project.id, ticket.id);
                      }}
                    >
                      <strong>{ticket.title}</strong>
                      <span className="ticket-row-meta">
                        {taskTypeMeta(ticket.type).label}
                        <span className={`badge ${statuses[ticket.status].badge}`}>{statuses[ticket.status].label}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </aside>
        <section className="stream-panel discussion-panel" aria-label="Ticket detail">
          {project && ticketId ? (
            <TicketPanel key={ticketId} id={ticketId} project={project} onChanged={refresh} />
          ) : (
            <>
              <TicketHeader title="Select a ticket" />
              <div className="stream-body">
                <p className="empty-state discussion-empty">
                  {project ? 'Choose a ticket from the rail or submit a new one.' : projects.length ? 'Choose a project with ticket access.' : 'You have no projects with ticket access yet.'}
                </p>
              </div>
            </>
          )}
        </section>
      </div>
      {creating && project ? (
        <NewTicketDialog
          projectId={project.id}
          canTriage={project.role !== 'guest'}
          onCreated={async (ticket) => {
            setCreating(false);
            const current = new URLSearchParams(window.location.search);
            if (window.location.pathname === '/tickets' && current.get('project') === project.id) {
              selectTicket(project.id, ticket.id);
              await refresh();
            }
          }}
          onCancel={() => setCreating(false)}
        />
      ) : null}
    </>
  );
}

function NewTicketDialog({ projectId, canTriage, onCreated, onCancel }: {
  projectId: string;
  canTriage: boolean;
  onCreated: (ticket: TicketDetail) => Promise<void>;
  onCancel: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError(null);
    setPending(true);
    try {
      await onCreated(await saveTicket('/api/tickets', 'POST', {
        project_id: projectId,
        type: form.get('type'),
        ...(canTriage ? { priority: form.get('priority') } : {}),
        title: form.get('title'),
        description: form.get('description'),
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the ticket.');
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="modal-overlay" role="presentation" onClick={() => { if (!pending) onCancel(); }}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="new-ticket-title" onClick={(event) => event.stopPropagation()}>
        <header className="modal-head"><h2 id="new-ticket-title">New ticket</h2></header>
        <form onSubmit={submit}>
          <div className="modal-body">
            <label className="form-field">
              <span className="form-label">Type</span>
              <select className="form-select" name="type" defaultValue="bug">
                {TICKET_TYPES.map((type) => <option key={type} value={type}>{taskTypeMeta(type).label}</option>)}
              </select>
            </label>
            {canTriage ? (
              <label className="form-field">
                <span className="form-label">Priority</span>
                <select className="form-select" name="priority" defaultValue="medium">
                  {TASK_PRIORITIES.map((priority) => <option key={priority.id} value={priority.id}>{priority.label}</option>)}
                </select>
              </label>
            ) : null}
            <label className="form-field">
              <span className="form-label">Title</span>
              <input className="form-input" name="title" maxLength={200} required />
            </label>
            <label className="form-field">
              <span className="form-label">Description</span>
              <textarea className="form-textarea" name="description" rows={7} maxLength={20000} required />
            </label>
            <p className="form-help">Everyone with ticket access to this project can read your report.</p>
            {error ? <p className="form-error" role="alert">{error}</p> : null}
          </div>
          <footer className="modal-foot">
            <button type="button" className="btn btn-ghost" disabled={pending} onClick={onCancel}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={pending}>Submit ticket</button>
          </footer>
        </form>
      </div>
    </div>
  );
}

function TicketHeader({ title, subtitle, labels, children }: {
  title: string;
  subtitle?: string;
  labels?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <header className="panel-head stream-header ticket-stream-header">
      <div className="stream-header-view">
        <div className="stream-header-main">
          <h2 className="stream-title">{title}</h2>
          {subtitle ? <p className="stream-sub">{subtitle}</p> : null}
        </div>
        {labels}
        {children ? <div className="stream-header-actions">{children}</div> : null}
      </div>
    </header>
  );
}

function TicketPanel({ id, project, onChanged }: {
  id: string;
  project: TicketProject;
  onChanged: () => Promise<void>;
}) {
  const person = useSessionPerson();
  const url = `/api/tickets/${encodeURIComponent(id)}`;
  const { data, loading, error, refresh } = useJsonFetch<{ ticket: TicketDetail }>(url);
  const [comment, setComment] = useState('');
  const [taskId, setTaskId] = useState('');
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const ticket = data?.ticket;

  async function change(suffix: string, method: 'POST' | 'PATCH', body?: object, after?: () => void) {
    setPending(true);
    setSaveError(null);
    try {
      await saveTicket(url + suffix, method, body);
      after?.();
      await Promise.all([refresh(), onChanged()]);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not update the ticket.');
    } finally {
      setPending(false);
    }
  }

  if (loading || error || !ticket || ticket.project_id !== project.id) {
    return <TicketHeader title={loading ? 'Loading ticket…' : 'Ticket unavailable'} />;
  }

  const canTriage = project.role !== 'guest';
  const status = statuses[ticket.status];
  const taskHref = ticket.task && `/dashboard?task=${encodeURIComponent(ticket.task.short_id)}`;

  return (
    <>
      <TicketHeader
        title={ticket.title}
        subtitle={project.name}
        labels={(
          <TaskLabelPills
            label="Ticket labels"
            value={{ taskType: ticket.type, priority: ticket.priority, category: '' }}
            allowedTypes={TICKET_TYPES}
            showCategory={false}
            disabled={pending}
            onChange={canTriage ? (next) => {
              if (next.taskType !== ticket.type) return change('', 'PATCH', { type: next.taskType });
              if (next.priority !== ticket.priority) return change('', 'PATCH', { priority: next.priority });
            } : undefined}
          />
        )}
      >
        {canTriage ? (
          <>
            <button type="button" className="task-view-details-toggle" aria-expanded={detailsOpen} onClick={() => setDetailsOpen((open) => !open)}>
              Details
            </button>
            <select className={`badge ${status.badge} task-view-status-badge`} aria-label="Status" value={ticket.status} disabled={pending} onChange={(event) => void change('', 'PATCH', { status: event.target.value })}>
              {TICKET_STATUSES.map((value) => <option key={value} value={value}>{statuses[value].label}</option>)}
            </select>
          </>
        ) : <span className={`badge ${status.badge}`}>{status.label}</span>}
      </TicketHeader>
      <div className="stream-body">
        {saveError ? <p className="form-error discussion-error" role="alert">{saveError}</p> : null}
        <div className="discussion-content">
          {canTriage && detailsOpen ? (
            <section className="discussion-details" aria-label="Ticket details">
              <div className="task-view-details">
                <div className="task-view-detail-block">
                  <span className="form-label">Linked task</span>
                  {ticket.task && taskHref ? (
                    <div className="ticket-actions">
                      <Link href={taskHref}>{ticket.task.short_id} · {ticket.task.title}</Link>
                      <button type="button" className="btn btn-ghost btn-sm" disabled={pending} onClick={() => void change('', 'PATCH', { task_id: null })}>Unlink task</button>
                    </div>
                  ) : (
                    <div><button type="button" className="btn btn-sm" disabled={pending} onClick={() => void change('/task', 'POST')}>Create task from ticket</button></div>
                  )}
                  <form className="ticket-actions" onSubmit={(event) => {
                    event.preventDefault();
                    if (!pending && taskId.trim()) void change('', 'PATCH', { task_id: taskId }, () => setTaskId(''));
                  }}>
                    <label className="form-field">
                      <span className="form-label">Existing task ID</span>
                      <input className="form-input" value={taskId} onChange={(event) => setTaskId(event.target.value)} required />
                    </label>
                    <button type="submit" className="btn" disabled={pending || !taskId.trim()}>{ticket.task ? 'Replace link' : 'Link task'}</button>
                  </form>
                </div>
              </div>
            </section>
          ) : null}
          <div className="chat-thread" role="log" aria-live="polite" aria-label="Ticket discussion">
            <div className="chat-scroll">
              <ChatMessage role="assistant" header={<>{ticket.author} · <time dateTime={ticket.created_at}>{new Date(ticket.created_at).toLocaleString()}</time></>}>
                <MarkdownMessage text={ticket.description} />
              </ChatMessage>
              {ticket.comments.map((item) => (
                <ChatMessage
                  key={item.id}
                  role={item.author === person?.displayName ? 'user' : 'assistant'}
                  header={<>{item.author} · <time dateTime={item.created_at}>{new Date(item.created_at).toLocaleString()}</time></>}
                >
                  <MarkdownMessage text={item.text} />
                </ChatMessage>
              ))}
            </div>
          </div>
          <footer className="task-compose-footer">
            <ChatCommentComposer
              id="ticket-comment"
              value={comment}
              onChange={setComment}
              onSubmit={(event) => {
                event.preventDefault();
                if (!pending && comment.trim()) void change('/comments', 'POST', { text: comment }, () => setComment(''));
              }}
              busy={pending}
              maxLength={20000}
            />
          </footer>
        </div>
      </div>
    </>
  );
}
