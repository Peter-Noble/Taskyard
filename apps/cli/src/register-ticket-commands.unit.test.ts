import { Command } from 'commander';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { registerTicketCommands } from './register-ticket-commands.js';

beforeEach(() => {
  vi.stubEnv('TASKYARD_SERVER_URL', 'https://taskyard.test');
  vi.stubEnv('TASKYARD_SESSION_TOKEN', 'fixture-session');
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

function run(...args: string[]) {
  const cli = new Command();
  registerTicketCommands(cli);
  return cli.parseAsync(['ticket', ...args], { from: 'user' });
}

it('lists tickets for a specific project or across accessible projects', async () => {
  const fetchMock = vi.spyOn(globalThis, 'fetch')
    .mockImplementation(async () => Response.json({ tickets: [] }));
  const output = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);

  await run('list', '--project', 'project-1');
  await run('list', '--all-projects');

  expect(fetchMock).toHaveBeenNthCalledWith(1, 'https://taskyard.test/api/tickets?project_id=project-1', expect.any(Object));
  expect(fetchMock).toHaveBeenNthCalledWith(2, 'https://taskyard.test/api/tickets?all_projects=1', expect.any(Object));
  expect(output).toHaveBeenCalledWith('{"tickets":[]}\n');
});

it('looks up a ticket number and prints its discussion using the existing sign-in', async () => {
  const response = { ticket: { short_id: 'TKT-12', comments: [{ text: 'More information' }] } };
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(response));
  const output = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);

  await run('get', 'TKT-12');

  expect(fetchMock).toHaveBeenCalledWith('https://taskyard.test/api/tickets/TKT-12', expect.objectContaining({
    headers: expect.objectContaining({ Authorization: 'Bearer fixture-session' }),
  }));
  expect(output).toHaveBeenCalledWith(`${JSON.stringify(response)}\n`);
});

it('posts a signed-in comment to the ticket discussion', async () => {
  const response = { ticket: { short_id: 'TKT-12', comments: [{ text: 'First line\nSecond line' }] } };
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(response, { status: 201 }));
  const output = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);

  await run('comment', 'TKT-12', 'First line\nSecond line');

  expect(fetchMock).toHaveBeenCalledWith('https://taskyard.test/api/tickets/TKT-12/comments', expect.objectContaining({
    method: 'POST',
    headers: expect.objectContaining({ Authorization: 'Bearer fixture-session' }),
    body: JSON.stringify({ text: 'First line\nSecond line' }),
  }));
  expect(output).toHaveBeenCalledWith(`${JSON.stringify(response)}\n`);
});

it('updates ticket fields and sends an explicit null when clearing priority', async () => {
  const fetchMock = vi.spyOn(globalThis, 'fetch')
    .mockImplementation(async () => Response.json({ ticket: { short_id: 'TKT-12' } }));
  vi.spyOn(process.stdout, 'write').mockImplementation(() => true);

  await run('update', 'TKT-12', '--type', 'documentation', '--status', 'in_progress', '--priority', 'high');
  await run('update', 'TKT-12', '--clear-priority');

  expect(fetchMock).toHaveBeenNthCalledWith(1, 'https://taskyard.test/api/tickets/TKT-12', expect.objectContaining({
    method: 'PATCH',
    body: JSON.stringify({ type: 'documentation', status: 'in_progress', priority: 'high' }),
  }));
  expect(fetchMock).toHaveBeenNthCalledWith(2, 'https://taskyard.test/api/tickets/TKT-12', expect.objectContaining({
    method: 'PATCH',
    body: JSON.stringify({ priority: null }),
  }));
});
