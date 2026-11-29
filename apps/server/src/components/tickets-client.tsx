'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { TICKET_STATUSES, type Ticket, type TicketDetail, type TicketProject, type TicketStatus } from '@taskyard/protocol';
import { AppShell } from '@/components/app-shell';
import { useJsonFetch } from '@/lib/hooks/use-json-fetch';

const statusLabels: Record<TicketStatus, string> = { open: 'Open', planned: 'Planned', closed: 'Closed' };

function ticketsHref(projectId: string, ticketId?: string) {
  const params = new URLSearchParams({ project: projectId });
  if (ticketId) params.set('ticket', ticketId);
  return `/tickets?${params}`;
}

async function saveTicket(url: string, method: 'POST' | 'PATCH', input?: object) {
  const res = await fetch(url, {
    method,
    ...(input ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) } : {}),
  });
  const data = await res.json() as { ticket?: TicketDetail; error?: string };
  if (!res.ok || !data.ticket) throw new Error(data.error || 'Could not save the ticket.');
  return data.ticket;
}

export function TicketsClient({ projects, project, ticketId, projectUnavailable }: {
  projects: TicketProject[];
  project?: TicketProject;
  ticketId?: string;
  projectUnavailable: boolean;
}) {
  const router = useRouter();
  return (
    <AppShell>
      <div className="tickets-page main-padded">
        <header className="tickets-heading">
          <h1>Tickets</h1>
          {projects.length ? (
            <label className="form-field">
              <span className="form-label">Project</span>
              <select className="form-select" value={project?.id ?? ''} onChange={(event) => router.push(ticketsHref(event.target.value))}>
                {!project ? <option value="" disabled>Choose project</option> : null}
                {projects.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
              </select>
            </label>
          ) : null}
        </header>
        {project ? <ProjectTickets key={project.id} project={project} ticketId={ticketId} /> : (
          <p className="empty-state">{projectUnavailable ? 'Project unavailable.' : 'You have no projects with ticket access yet.'}</p>
        )}
      </div>
    </AppShell>
  );
}

function ProjectTickets({ project, ticketId }: { project: TicketProject; ticketId?: string }) {
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const { data, loading, error, refresh } = useJsonFetch<{ tickets: Ticket[] }>(
    `/api/tickets?project_id=${encodeURIComponent(project.id)}`,
  );

  function created(ticket: TicketDetail) {
    setCreating(false);
    void refresh();
    router.push(ticketsHref(project.id, ticket.id));
  }

  return (
    <div className="tickets-workspace">
      <aside className="ticket-list" aria-label="Project tickets">
        <div className="ticket-list-actions">
          <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>New ticket</button>
        </div>
        {error ? <p className="empty-state" role="alert">Could not load tickets.</p> : loading ? (
          <p className="empty-state">Loading tickets…</p>
        ) : data?.tickets.length ? (
          <ul>
            {data.tickets.map((ticket) => (
              <li key={ticket.id}>
                <Link href={ticketsHref(project.id, ticket.id)} aria-current={!creating && ticketId === ticket.id ? 'page' : undefined} onClick={() => setCreating(false)}>
                  <strong>{ticket.title}</strong>
                  <span>{ticket.type === 'bug' ? 'Bug' : 'Feature request'} · {statusLabels[ticket.status]}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : <p className="empty-state">No tickets yet.</p>}
      </aside>
      <section className="ticket-panel" aria-label={creating ? 'New ticket' : 'Ticket details'}>
        {creating ? (
          <NewTicketForm projectId={project.id} onCreated={created} onCancel={() => setCreating(false)} />
        ) : ticketId ? (
          <TicketPanel key={ticketId} id={ticketId} project={project} onChanged={refresh} />
        ) : <p className="empty-state">Select a ticket to view the discussion.</p>}
      </section>
    </div>
  );
}

function NewTicketForm({ projectId, onCreated, onCancel }: {
  projectId: string;
  onCreated: (ticket: TicketDetail) => void;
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
      onCreated(await saveTicket('/api/tickets', 'POST', {
        project_id: projectId,
        type: form.get('type'),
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
    <form className="ticket-form" onSubmit={submit}>
      <h2>New ticket</h2>
      <label className="form-field">
        <span className="form-label">Type</span>
        <select className="form-select" name="type">
          <option value="bug">Bug</option>
          <option value="feature">Feature request</option>
        </select>
      </label>
      <label className="form-field">
        <span className="form-label">Title</span>
        <input className="form-input" name="title" maxLength={200} required />
      </label>
      <label className="form-field">
        <span className="form-label">Description</span>
        <textarea className="form-textarea" name="description" rows={6} maxLength={20000} required />
      </label>
      <p className="form-help">Everyone with ticket access to this project can read your report.</p>
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      <div className="ticket-actions">
        <button type="submit" className="btn btn-primary" disabled={pending}>Submit ticket</button>
        <button type="button" className="btn" disabled={pending} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function TicketPanel({ id, project, onChanged }: {
  id: string;
  project: TicketProject;
  onChanged: () => Promise<void>;
}) {
  const url = `/api/tickets/${encodeURIComponent(id)}`;
  const { data, loading, error, refresh } = useJsonFetch<{ ticket: TicketDetail }>(url);
  const [comment, setComment] = useState('');
  const [taskId, setTaskId] = useState('');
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

  if (loading) return <p className="empty-state">Loading ticket…</p>;
  if (error || !ticket || ticket.project_id !== project.id) return <p className="empty-state">Ticket unavailable.</p>;

  return (
    <>
      <header className="ticket-detail-heading">
        <h2>{ticket.title}</h2>
        <p className="form-help">
          {ticket.type === 'bug' ? 'Bug' : 'Feature request'} · {statusLabels[ticket.status]} · {ticket.author} · <time dateTime={ticket.created_at}>{new Date(ticket.created_at).toLocaleDateString()}</time>
        </p>
      </header>
      <p className="ticket-text">{ticket.description}</p>
      {project.role !== 'guest' ? (
        <section className="ticket-triage" aria-label="Ticket triage">
          <label className="form-field">
            <span className="form-label">Status</span>
            <select className="form-select" value={ticket.status} disabled={pending} onChange={(event) => void change('', 'PATCH', { status: event.target.value })}>
              {TICKET_STATUSES.map((status) => <option key={status} value={status}>{statusLabels[status]}</option>)}
            </select>
          </label>
          {ticket.task ? (
            <div className="ticket-actions">
              <Link href={`/dashboard?task=${encodeURIComponent(ticket.task.short_id)}`}>{ticket.task.short_id} · {ticket.task.title}</Link>
              <button type="button" className="btn btn-ghost btn-sm" disabled={pending} onClick={() => void change('', 'PATCH', { task_id: null })}>Unlink task</button>
            </div>
          ) : (
            <button type="button" className="btn" disabled={pending} onClick={() => void change('/task', 'POST')}>Create task from ticket</button>
          )}
          <form className="ticket-actions" onSubmit={(event) => {
            event.preventDefault();
            void change('', 'PATCH', { task_id: taskId }, () => setTaskId(''));
          }}>
            <label className="form-field">
              <span className="form-label">Existing task ID</span>
              <input className="form-input" placeholder="e.g. TA-60" value={taskId} onChange={(event) => setTaskId(event.target.value)} required />
            </label>
            <button type="submit" className="btn" disabled={pending || !taskId.trim()}>{ticket.task ? 'Replace link' : 'Link task'}</button>
          </form>
        </section>
      ) : null}
      <section className="ticket-discussion" aria-label="Comments">
        <h3>Comments</h3>
        {ticket.comments.length ? (
          <ol>
            {ticket.comments.map((item) => (
              <li key={item.id}>
                <div className="ticket-comment-heading">
                  <strong>{item.author}</strong>
                  <time dateTime={item.created_at}>{new Date(item.created_at).toLocaleString()}</time>
                </div>
                <p className="ticket-text">{item.text}</p>
              </li>
            ))}
          </ol>
        ) : <p className="form-help">No comments yet.</p>}
        <form className="ticket-form" onSubmit={(event) => {
          event.preventDefault();
          void change('/comments', 'POST', { text: comment }, () => setComment(''));
        }}>
          <label className="form-field">
            <span className="form-label">Add a comment</span>
            <textarea className="form-textarea" rows={3} maxLength={20000} value={comment} onChange={(event) => setComment(event.target.value)} required />
          </label>
          <p className="form-help">Comments are visible to everyone with ticket access to this project.</p>
          <button type="submit" className="btn btn-primary" disabled={pending || !comment.trim()}>Post comment</button>
        </form>
      </section>
      {saveError ? <p className="form-error" role="alert">{saveError}</p> : null}
    </>
  );
}
