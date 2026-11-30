'use client';

import { useState, type FormEvent } from 'react';
import type { ProjectRole } from '@taskyard/protocol';
import Link from 'next/link';
import { useJsonFetch } from '@/lib/hooks/use-json-fetch';

type AccessEntry = { username: string; display_name: string; role: ProjectRole };

export function ProjectAccessEditor({ projectId }: { projectId: string }) {
  const url = `/api/projects/${encodeURIComponent(projectId)}/access`;
  const { data, error: loadError, refresh } = useJsonFetch<{ access: AccessEntry[] }>(url, 0);
  const [username, setUsername] = useState('');
  const [role, setRole] = useState<'member' | 'guest'>('guest');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function changeAccess(target: string, nextRole: 'member' | 'guest' | null) {
    setPending(true);
    setError(null);
    try {
      const res = await fetch(url, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: target, role: nextRole }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Could not update project access.');
      if (nextRole) setUsername('');
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update project access.');
    } finally {
      setPending(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void changeAccess(username, role);
  }

  return (
    <section className="project-access-editor" aria-label="Project access">
      <h3>Project access</h3>
      {loadError ? <p role="alert">Could not load project access.</p> : null}
      <ul className="project-access-list">
        {data?.access.map((entry) => (
          <li key={entry.username}>
            <span>{entry.display_name} <span className="form-help">({entry.username})</span></span>
            <span className="project-access-role">{entry.role}</span>
            {entry.role !== 'owner' ? (
              <button type="button" className="btn btn-ghost btn-sm" disabled={pending} onClick={() => void changeAccess(entry.username, null)}>
                Remove access
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      <form className="project-access-form" onSubmit={submit}>
        <label className="form-field">
          <span className="form-label">Username</span>
          <input className="form-input" value={username} onChange={(event) => setUsername(event.target.value)} required />
        </label>
        <label className="form-field">
          <span className="form-label">Role</span>
          <select className="form-select" value={role} onChange={(event) => setRole(event.target.value === 'member' ? 'member' : 'guest')}>
            <option value="guest">Guest</option>
            <option value="member">Member</option>
          </select>
        </label>
        <button type="submit" className="btn btn-primary" disabled={pending}>Save access</button>
      </form>
      <p className="form-help">Create an account in <Link href="/people">People</Link> before granting project access.</p>
      {error ? <p className="form-error" role="alert">{error}</p> : null}
    </section>
  );
}
