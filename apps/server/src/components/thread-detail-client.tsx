'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Machine, ThreadDetail } from '@taskyard/protocol';
import { AppShell } from '@/components/app-shell';
import { EventTerminal, FilterTabs } from '@/components/event-terminal';
import { NewThreadModal } from '@/components/new-thread-modal';
import { PendingInteractionWidget } from '@/components/pending-interaction-widget';
import { ThreadFollowUp, canSendFollowUp } from '@/components/thread-follow-up';
import { useEventStream } from '@/lib/hooks/use-event-stream';
import { useJsonFetch } from '@/lib/hooks/use-json-fetch';
import {
  type EventFilter,
  formatAgentLabel,
  formatDuration,
  threadTitle,
} from '@/lib/format-ui';
import { extractPendingInteraction } from '@/lib/pending-interaction';

type ThreadDetailClientProps = {
  initialThread: ThreadDetail;
};

export function ThreadDetailClient({ initialThread }: ThreadDetailClientProps) {
  const router = useRouter();
  const [thread, setThread] = useState(initialThread);
  const [filter, setFilter] = useState<EventFilter>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [acting, setActing] = useState(false);
  const [dismissedRequestId, setDismissedRequestId] = useState<string | null>(null);

  useEffect(() => {
    setThread(initialThread);
  }, [initialThread]);

  const events = useEventStream(thread.id);
  const { data: machinesData } = useJsonFetch<{ machines: Machine[] }>('/api/machines', 10000);
  const machineIp = machinesData?.machines.find((machine) => machine.id === thread.machine_id)?.ip_address ?? null;

  const refreshThread = useCallback(async () => {
    const res = await fetch(`/api/threads/${thread.id}`);
    if (res.ok) {
      const data = await res.json();
      setThread(data.thread);
    }
  }, [thread.id]);

  async function runAction(action: 'kill' | 'close') {
    setActing(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/threads/${thread.id}/${action}`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `${action} failed`);
      setThread((prev) => ({ ...prev, ...data.thread, events: prev.events }));
      await refreshThread();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : `${action} failed`);
    } finally {
      setActing(false);
    }
  }

  const terminalEvents = events.length ? events : thread.events;

  const pending = useMemo(() => {
    const found = extractPendingInteraction(terminalEvents);
    if (!found || found.request_id === dismissedRequestId) return null;
    return found;
  }, [terminalEvents, dismissedRequestId]);

  const canKill = ['pending', 'spawning', 'running', 'paused'].includes(thread.status);
  const canClose = ['completed', 'error'].includes(thread.status);
  const webUrl = thread.web_port && machineIp ? `http://${machineIp}:${thread.web_port}` : null;
  const showFollowUp = canSendFollowUp(thread.status);

  return (
    <AppShell
      pageTitle={threadTitle(thread)}
      actions={
        <>
          <button type="button" className="btn btn-primary" onClick={() => setModalOpen(true)}>
            New Thread
          </button>
        </>
      }
    >
      <div className="main-padded">
        <div className="detail-layout">
          <section className="card thread-detail-main" style={{ padding: 'var(--space-4)', minHeight: 0 }}>
            <FilterTabs filter={filter} onChange={setFilter} />
            <EventTerminal
              events={terminalEvents}
              filter={filter}
              emptyMessage="Waiting for agent events…"
              minHeight={420}
            />
            {pending ? (
              <PendingInteractionWidget
                threadId={thread.id}
                interaction={pending}
                onResolved={() => setDismissedRequestId(pending.request_id)}
              />
            ) : null}
            {showFollowUp ? (
              <footer className="thread-detail-compose">
                <ThreadFollowUp threadId={thread.id} status={thread.status} />
              </footer>
            ) : null}
          </section>

          <aside className="card detail-sidebar">
            <h2 className="card-title">{thread.idea_id ? 'Idea' : 'Project'}</h2>
            <dl className="meta-dl">
              <dt>{thread.idea_id ? 'Origin' : 'Repository'}</dt>
              <dd>
                {thread.idea_id ? (
                  <a href={`/ideas?idea=${encodeURIComponent(thread.idea_short_id ?? thread.idea_id)}`}>
                    {thread.idea_short_id} · {thread.project_name}
                  </a>
                ) : (
                  thread.project_name ?? thread.project_id
                )}
              </dd>
              {thread.branch ? (
                <>
                  <dt>Branch</dt>
                  <dd>
                    <code style={{ fontFamily: 'var(--font-mono)', fontSize: 12 }}>{thread.branch}</code>
                  </dd>
                </>
              ) : null}
              <dt>Agent</dt>
              <dd>
                <span className="agent-tag">{formatAgentLabel(thread.agent_type)}</span>
              </dd>
              <dt>Machine</dt>
              <dd>
                {thread.machine_name ?? '—'}
                {machineIp ? ` · ${machineIp}` : ''}
              </dd>
              <dt>Started</dt>
              <dd>
                {thread.started_at
                  ? `${new Date(thread.started_at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })} · ${formatDuration(thread.started_at ?? thread.created_at)} ago`
                  : formatDuration(thread.created_at)}
              </dd>
            </dl>

            {thread.web_port ? (
              <>
                <h2 className="card-title">Preview</h2>
                <div className="port-links">
                  <a className="port-chip" href={webUrl ?? '#'} target="_blank" rel="noreferrer" onClick={(e) => { if (!webUrl) e.preventDefault(); }}>
                    Web :{thread.web_port}
                  </a>
                </div>
              </>
            ) : null}

            <div className="action-stack">
              {canKill ? (
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={acting}
                  onClick={() => runAction('kill')}
                >
                  Kill thread
                </button>
              ) : null}
              {canClose ? (
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={acting}
                  onClick={() => runAction('close')}
                >
                  Close
                </button>
              ) : null}
              <button type="button" className="btn btn-ghost" onClick={() => router.push('/dashboard')}>
                Back to dashboard
              </button>
            </div>
            {actionError ? <p className="modal-error">{actionError}</p> : null}
          </aside>
        </div>
      </div>

      <NewThreadModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onCreated={(id) => router.push(`/threads/${id}`)}
      />
    </AppShell>
  );
}
