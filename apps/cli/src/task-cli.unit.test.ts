import { Command } from 'commander';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readProjectFile } from './project-file.js';
import { registerIdeaCommands } from './register-idea-commands.js';
import { registerTaskCommands } from './register-task-commands.js';
import { registerTicketCommands } from './register-ticket-commands.js';
import { cmdSetup, DEFAULT_SERVER_URL } from './task-cli.js';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('taskyard setup', () => {
  it('writes the hosted server URL by default', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ty-setup-'));
    const previousServerUrl = process.env.TASKYARD_SERVER_URL;
    delete process.env.TASKYARD_SERVER_URL;
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ decisions: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    try {
      await cmdSetup({ project: 'proj-1', dir: root }, false);

      expect(readProjectFile(root)?.server_url).toBe(DEFAULT_SERVER_URL);
      expect(fetchMock).toHaveBeenCalledWith(
        `${DEFAULT_SERVER_URL}/api/decisions?project_id=proj-1`,
        expect.any(Object),
      );
    } finally {
      if (previousServerUrl === undefined) delete process.env.TASKYARD_SERVER_URL;
      else process.env.TASKYARD_SERVER_URL = previousServerUrl;
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

function runCommand(...args: string[]) {
  const program = new Command().exitOverride().configureOutput({ writeErr: () => {} });
  registerTaskCommands(program);
  registerIdeaCommands(program);
  registerTicketCommands(program);
  return program.parseAsync(args, { from: 'user' });
}

function run(...args: string[]) {
  return runCommand('task', ...args);
}

describe('task comment attribution', () => {
  it.each([
    { mode: 'by default', flags: [], actor: "Peter's agent", body: { text: 'Fixed.' } },
    { mode: 'with --user', flags: ['--user'], actor: 'Peter', body: { text: 'Fixed.', as_user: true } },
  ])('posts a comment $mode', async ({ flags, actor, body }) => {
    const reply = {
      activity: {
        type: 'comment', actor, text: 'Fixed.',
        created_at: new Date(0).toISOString(),
      },
    };
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) =>
      init?.method === 'POST' ? Response.json(reply, { status: 201 }) : Response.json({ decisions: [] }),
    );
    const output = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);

    await run('comment', 'EX-1', 'Fixed.', ...flags);

    expect(fetch).toHaveBeenCalledWith(
      expect.stringContaining('/api/tasks/EX-1/comments'),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify(body),
      }),
    );
    expect(output).toHaveBeenCalledWith(`${JSON.stringify(reply)}\n`);
  });
});

describe('task labels', () => {
  it('sends type, priority, and category when creating and updating a task', async () => {
    const task = { short_id: 'EX-1', task_type: 'bug', priority: 'high', category: 'CLI auth' };
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ task, decisions: [] }));
    const output = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);

    await run('create', '--project', 'proj-1', '--title', 'Login issue',
      '--type', 'bug', '--priority', 'high', '--category', 'CLI auth', '--status', 'ready', '--pretty');
    const create = fetch.mock.calls[0]?.[1];
    expect(create?.method).toBe('POST');
    expect(JSON.parse(create?.body as string)).toEqual({
      project_id: 'proj-1', title: 'Login issue', status: 'ready', task_type: 'bug', priority: 'high', category: 'CLI auth',
    });
    expect(output.mock.calls[0]?.[0]).toContain('type: bug\npriority: high\ncategory: CLI auth');

    fetch.mockClear();
    await run('update', 'EX-1', '--type', 'design', '--priority', 'low', '--category', 'Terminal');
    const patch = fetch.mock.calls[0]?.[1];
    expect(patch?.method).toBe('PATCH');
    expect(JSON.parse(patch?.body as string)).toEqual({
      task_type: 'design', priority: 'low', category: 'Terminal',
    });

    fetch.mockClear();
    await run('update', 'EX-1', '--clear-category');
    expect(JSON.parse(fetch.mock.calls[0]?.[1]?.body as string)).toEqual({
      category: null,
    });
  });

  it('rejects invalid choices and conflicting category flags before calling the server', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch');
    await expect(run('create', '--title', 'Login issue', '--type', 'defect')).rejects.toThrow(/Allowed choices/);
    await expect(run('update', 'EX-1', '--priority', 'urgent')).rejects.toThrow(/Allowed choices/);
    await expect(run('update', 'EX-1', '--category', 'Terminal', '--clear-category')).rejects.toThrow(/cannot be used with/);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('CLI action attribution', () => {
  it.each([
    ['task', 'create', '--project', 'proj-1', '--title', 'New task'],
    ['task', 'update', 'EX-1', '--description', 'New brief'],
    ['task', 'status', 'EX-1', 'waiting', '--reason', 'Waiting for review'],
    ['task', 'claim', 'EX-1', '--as', 'Assigned agent'],
    ['idea', 'create', '--title', 'New idea'],
    ['idea', 'update', 'ID-1', '--title', 'New title'],
    ['idea', 'comment', 'ID-1', 'A comment'],
    ['idea', 'archive', 'ID-1'],
    ['idea', 'archive', 'ID-1', '--restore'],
    ['idea', 'promote', 'ID-1'],
    ['ticket', 'comment', 'TKT-1', 'A comment'],
  ])('uses explicit personal attribution for %s %s only with --user', async (...args) => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ decisions: [] }));
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);

    await runCommand(...args);
    await runCommand(...args, '--user');

    const bodies = fetch.mock.calls.flatMap(([, init]) => init?.body ? [JSON.parse(String(init.body))] : []);
    expect(bodies).toHaveLength(2);
    expect(bodies[0]).not.toHaveProperty('as_user');
    expect(bodies[1]).toEqual({ ...bodies[0], as_user: true });
    expect(bodies[0]).not.toHaveProperty('actor');
    expect(stderr).not.toHaveBeenCalled();
  });
});

describe('task decision attribution', () => {
  it.each([
    ['add', '--choice', 'New choice'],
    ['edit', 'D-014', '--choice', 'Revised choice'],
    ['delete', 'D-014'],
  ])('lets a person run decision %s as themselves', async (...args) => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      if (init?.method === 'DELETE') return Response.json({ task: { short_id: 'EX-1' } });
      if (init?.method === 'POST' || init?.method === 'PATCH') return Response.json({ decision: { id: 'D-014' } });
      return Response.json({ decisions: [] });
    });
    const errorOutput = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true);

    await run('decision', ...args, '--task', 'EX-1', '--user');

    const url = new URL(String(fetch.mock.calls[0]?.[0]));
    expect(url.pathname).toBe('/api/tasks/EX-1/decisions');
    expect(url.searchParams.get('as_user')).toBe('true');
    expect(errorOutput).not.toHaveBeenCalled();
  });
});

describe('task decision delete', () => {
  it('deletes a decision on the specified task and returns the updated task', async () => {
    const task = { short_id: 'EX-1', decisions: [] };
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) =>
      Response.json(init?.method === 'DELETE' ? { task } : { decisions: [] }),
    );
    const output = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);

    await run('decision', 'delete', 'D-014', '--task', 'EX-1');

    expect(fetch).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('/api/tasks/EX-1/decisions?decision_id=D-014'),
      expect.objectContaining({ method: 'DELETE' }),
    );
    expect(output).toHaveBeenCalledWith(`${JSON.stringify({ task })}\n`);
  });

  it('requires the owning task before sending a request', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch');

    await expect(run('decision', 'delete', 'D-014')).rejects.toThrow(/--task/);

    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('task decision edit', () => {
  it('sends only the supplied changes and can clear the rationale', async () => {
    const decision = { id: 'D-014', choice: 'Keep the existing wording', why: '' };
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) =>
      Response.json(init?.method === 'PATCH' ? { decision } : { decisions: [] }),
    );
    const output = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);

    await run('decision', 'edit', 'D-014', '--task', 'EX-1', '--why', '');

    expect(fetch).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('/api/tasks/EX-1/decisions?decision_id=D-014'),
      expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ why: '' }) }),
    );
    expect(output).toHaveBeenCalledWith(`${JSON.stringify({ decision })}\n`);
  });
});

describe('task decision list', () => {
  it('lists the selected project in both output formats without exporting', async () => {
    const decisions = [{
      id: 'D-014', task_short_id: 'EX-1', choice: 'Keep the title', why: 'It fits', status: 'accepted',
    }];
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ decisions }));
    const output = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);

    await run('decision', 'list', '--project', 'proj-1');
    await run('decision', 'list', '--project', 'proj-1', '--pretty');

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls.map(([url]) => new URL(String(url)).search)).toEqual([
      '?project_id=proj-1', '?project_id=proj-1',
    ]);
    expect(output).toHaveBeenNthCalledWith(1, `${JSON.stringify({ decisions })}\n`);
    expect(output).toHaveBeenNthCalledWith(2, 'D-014\tEX-1\taccepted\tKeep the title\n  It fits\n');
  });
});

describe('task images', () => {
  it('sends repeated images without text and lets fetch set the multipart boundary', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ty-upload-'));
    try {
      const file = path.join(dir, 'test.png');
      fs.writeFileSync(file, 'example');
      vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
      const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_, init) =>
        init?.method === 'POST' ? Response.json({ activity: {} }) : Response.json({ decisions: [] }));
      await run('comment', 'EX-1', '--image', file, '--image', file, '--user');
      const init = fetch.mock.calls[0]![1]!;
      const form = init.body as FormData;
      expect(new Headers(init.headers).has('Content-Type')).toBe(false);
      expect(form.get('text')).toBe('');
      expect(form.get('as_user')).toBe('true');
      expect(form.getAll('image')).toHaveLength(2);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('checks access on reuse and repairs corrupted cached images', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ty-images-'));
    try {
      vi.stubEnv('TASKYARD_WORKSPACE', root);
      fs.mkdirSync(path.join(root, '.taskyard'));
      fs.writeFileSync(path.join(root, '.taskyard', 'project.json'), JSON.stringify({ project_id: 'test' }));
      vi.stubEnv('TASKYARD_SESSION_TOKEN', 'sample');
      const output = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
      const { createHash } = await import('node:crypto');
      const etag = '"' + createHash('sha256').update('example').digest('hex') + '"';
      const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
        if (!String(url).includes('/api/images/')) return Response.json({ decisions: [] });
        if (new Headers(init?.headers).get('if-none-match') === etag) return new Response(null, { status: 304 });
        return new Response('example', { headers: { 'Content-Type': 'image/webp', ETag: etag } });
      });
      await runCommand('image', 'get', 'example');
      const file = String(output.mock.calls[0]![0]).trim();
      expect(fs.readFileSync(file, 'utf8')).toBe('example');
      await runCommand('image', 'get', 'example');
      expect(new Headers(fetch.mock.calls.filter(([url]) => String(url).includes('/api/images/'))[1]![1]?.headers).get('if-none-match')).toBe(etag);
      fs.writeFileSync(file, 'bad');
      await runCommand('image', 'get', 'example');
      expect(fs.readFileSync(file, 'utf8')).toBe('example');
    } finally {
      vi.unstubAllEnvs();
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

it('asks from a JSON file and fetches the same request by ID', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ty-questions-'));
  const file = path.join(root, 'questions.json');
  const data = { title: 'Defaults', questions: [{ id: 'view', title: 'First view?', options: [] }] };
  fs.writeFileSync(file, JSON.stringify(data));
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
    Response.json({ activity: { type: 'question_set', request_id: '42' }, decisions: [] }));
  vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
  vi.stubEnv('TASKYARD_THREAD_ID', 'thread-1');
  try {
    await run('ask', 'EX-1', '--json-file', file);
    await run('get', 'EX-1', '--request', '42');
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/api/tasks/EX-1/questions'),
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ ...data, thread_id: 'thread-1' }) }));
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/api/tasks/EX-1/questions?request_id=42'), expect.anything());
  } finally {
    vi.unstubAllEnvs();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
