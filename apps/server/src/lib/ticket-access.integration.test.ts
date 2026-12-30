import sharp from 'sharp';
import * as review from '@/app/api/tasks/[id]/review/route';
import * as taskComments from '@/app/api/tasks/[id]/comments/route';
import * as images from '@/app/api/images/[id]/route';
import { createIdea, createSession, createTask, getDb, getProjectRole, getTaskById, personFromToken, pollCliLogin, startCliLogin } from '@taskyard/core';
import { people, threads } from '@taskyard/db';
import { createTestDb, type TestDbContext } from '@taskyard/test-utils';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as setup from '@/app/api/auth/setup/route';
import * as approveCli from '@/app/api/auth/cli/approve/route';
import * as revokeCli from '@/app/api/auth/cli/sessions/[id]/route';
import * as access from '@/app/api/projects/[id]/access/route';
import * as project from '@/app/api/projects/[id]/route';
import * as projects from '@/app/api/projects/route';
import * as search from '@/app/api/search/route';
import * as ideas from '@/app/api/ideas/route';
import * as idea from '@/app/api/ideas/[id]/route';
import * as ideaComments from '@/app/api/ideas/[id]/comments/route';
import * as ideaPromotion from '@/app/api/ideas/[id]/promote/route';
import * as tasks from '@/app/api/tasks/route';
import * as task from '@/app/api/tasks/[id]/route';
import * as claim from '@/app/api/tasks/[id]/claim/route';
import * as taskStream from '@/app/api/tasks/stream/route';
import * as thread from '@/app/api/threads/[id]/route';
import * as tickets from '@/app/api/tickets/route';
import * as ticket from '@/app/api/tickets/[id]/route';
import * as comments from '@/app/api/tickets/[id]/comments/route';
import * as ticketTask from '@/app/api/tickets/[id]/task/route';
import * as ticketStatusSummary from '@/app/api/tickets/status-summary/route';
import { readWebGate } from '@/lib/web-session';
import { middleware } from '@/middleware';

vi.mock('@taskyard/core', async (importOriginal) => ({
  ...await importOriginal<typeof import('@taskyard/core')>(),
  getDb: vi.fn(),
}));

function request(path: string, token?: string, method = 'GET', body?: object) {
  return new NextRequest(`http://localhost${path}`, {
    method,
    headers: {
      ...(token ? { Cookie: `taskyard_session=${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
}

function params(id: string) {
  return { params: Promise.resolve({ id }) };
}

describe('ticket and project access', () => {
  let context: TestDbContext;

  beforeEach(() => {
    context = createTestDb();
    vi.mocked(getDb).mockReturnValue(context.db);
  });
  afterEach(() => context.cleanup());

  function account(id: string, createdAt = new Date()) {
    context.db.insert(people).values({ id, username: id, displayName: id, passwordHash: 'fixture', createdAt }).run();
    return createSession(context.db, id, { kind: 'web', mustChangePassword: false }).token;
  }

  async function addProject(token: string, name: string) {
    const response = await projects.POST(request('/api/projects', token, 'POST', { name }));
    expect(response.status).toBe(201);
    return (await response.json()).project.id as string;
  }

  async function grant(token: string, id: string, username: string, role: 'member' | 'guest' | null) {
    const res = await access.PUT(
      request(`/api/projects/${id}/access`, token, 'PUT', { username, role }),
      params(id),
    );
    expect(res.status).toBe(200);
  }

  async function report(token: string, id: string, title: string) {
    const res = await tickets.POST(request('/api/tickets', token, 'POST', {
      project_id: id, title, type: 'bug', description: 'A report.',
    }));
    expect(res.status).toBe(201);
    return (await res.json()).ticket.id as string;
  }

  it('restricts task review to project staff and posts feedback with its image exactly once', async () => {
    const owner = account('owner');
    const projectId = await addProject(owner, 'Review');
    const other = account('other');
    await grant(owner, await addProject(owner, 'Other'), 'other', 'member');
    const created = createTask(context.db, { project_id: projectId, title: 'Review', status: 'review' });
    const endpoint = '/api/tasks/' + created.short_id;
    const target = params(created.short_id);
    const initial = await task.GET(request(endpoint, owner), target);
    const version = String((await initial.json()).task.review_version);
    const post = (token: string, status: string, text: string) => {
      const req = request(endpoint + '/review?status=' + status, token, 'POST', { text });
      req.headers.set('X-Review-Version', version);
      return review.POST(req, target);
    };
    expect((await post(other, 'merge', '')).status).toBe(404);
    expect((await post(owner, 'completed', '')).status).toBe(400);
    expect((await post(owner, 'ready', '  ')).status).toBe(400);
    const png = await sharp({ create: { width: 20, height: 10, channels: 3, background: 'red' } }).png().toBuffer();
    const form = new FormData();
    form.set('text', 'Fix the alignment');
    form.append('image', new Blob([new Uint8Array(png)], { type: 'image/png' }), 'review.png');
    const response = await review.POST(new Request('http://localhost' + endpoint + '/review?status=ready', {
      method: 'POST', headers: { Cookie: 'taskyard_session=' + owner, 'X-Review-Version': version }, body: form,
    }), target);
    expect(response.status).toBe(200);
    expect((await post(owner, 'merge', 'Late approval')).status).toBe(409);
    const detail = await task.GET(request(endpoint, owner), target);
    expect((await detail.json()).task).toMatchObject({
      status: 'ready',
      activity: [
        { type: 'comment', actor: 'owner', text: 'Fix the alignment', images: [{ width: 20, height: 10 }] },
        { type: 'status_change', actor: 'owner', from: 'review', to: 'ready' },
      ],
    });
  });

  it('stores ordered image-only task comments and restricts both image sizes to staff', async () => {
    const owner = account('owner');
    const projectId = await addProject(owner, 'Pictures');
    const other = account('other');
    await grant(owner, await addProject(owner, 'Other'), 'other', 'member');
    const created = createTask(context.db, { project_id: projectId, title: 'Review' });
    const endpoint = '/api/tasks/' + created.short_id;
    const png = await sharp({ create: { width: 2400, height: 1200, channels: 3, background: 'red' } }).png().toBuffer();
    const post = (files: Buffer[]) => {
      const form = new FormData();
      files.forEach(file => form.append('image', new Blob([new Uint8Array(file)], { type: 'image/png' }), 'test.png'));
      return taskComments.POST(new Request('http://localhost' + endpoint + '/comments', {
        method: 'POST', headers: { Cookie: 'taskyard_session=' + owner }, body: form,
      }), params(created.short_id));
    };
    expect((await post([png, Buffer.from('invalid')])).status).toBe(400);
    expect((await post(Array(7).fill(png))).status).toBe(400);
    const response = await post([png, png]);
    expect(response.status).toBe(201);
    const { activity } = await response.json();
    expect(activity.text).toBe('');
    expect(activity.images).toHaveLength(2);
    const { id } = activity.images[0];
    expect(activity.images[1].id).not.toBe(id);
    expect(activity.images[0]).toMatchObject({ width: 2048, height: 1024 });
    const detail = await task.GET(request(endpoint, owner), params(created.short_id));
    expect((await detail.json()).task.activity.filter((a: { type: string }) => a.type === 'comment')).toEqual([activity]);
    for (const suffix of ['', '?thumbnail']) {
      const url = '/api/images/' + id + suffix;
      expect((await images.GET(request(url, other), params(id))).status).toBe(404);
      const result = await images.GET(request(url, owner), params(id));
      expect(result.status).toBe(200);
      const meta = await sharp(Buffer.from(await result.arrayBuffer())).metadata();
      expect(meta).toMatchObject({ width: suffix ? 480 : 2048, format: 'webp' });
      const check = request(url, owner);
      check.headers.set('If-None-Match', result.headers.get('ETag')!);
      expect((await images.GET(check, params(id))).status).toBe(304);
    }
  });

  it('records CLI task and idea activity under the session actor unless personally attributed', async () => {
    const owner = account('owner');
    const projectId = await addProject(owner, 'Work');
    const { token } = createSession(context.db, 'owner', { kind: 'cli', mustChangePassword: false });
    const cli = (path: string, body: object, method = 'POST') => new Request(`http://localhost${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, actor: 'Caller-supplied label' }),
    });

    const createdTask = await tasks.POST(cli('/api/tasks', {
      project_id: projectId, title: 'A task', status: 'ready', description: 'Initial brief',
    }));
    expect(createdTask.status).toBe(201);
    const taskId = (await createdTask.json()).task.id;
    const taskPath = `/api/tasks/${taskId}`;
    const claimed = await claim.POST(cli(`${taskPath}/claim`, { assignee: 'Worker' }), params(taskId));
    expect(claimed.status).toBe(200);
    const edited = await task.PATCH(cli(taskPath, {
      description: 'Revised brief', status: 'waiting', wait_reason: 'Awaiting review',
    }, 'PATCH'), params(taskId));
    expect(edited.status).toBe(200);
    expect((await edited.json()).task).toMatchObject({ assignee: 'Worker' });
    const personallyEdited = await task.PATCH(cli(taskPath, { status: 'ready', as_user: true }, 'PATCH'), params(taskId));
    expect(personallyEdited.status).toBe(200);
    const taskHistory = (await personallyEdited.json()).task.activity;
    expect(taskHistory).toEqual(expect.arrayContaining([
      expect.objectContaining({ summary: 'set the brief', actor: "owner's agent" }),
      expect.objectContaining({ to: 'in_progress', actor: "owner's agent" }),
      expect.objectContaining({ summary: 'updated the brief', actor: "owner's agent" }),
      expect.objectContaining({ text: 'Awaiting review', actor: "owner's agent" }),
      expect.objectContaining({ to: 'waiting', actor: "owner's agent" }),
      expect.objectContaining({ to: 'ready', actor: 'owner' }),
    ]));

    const createdIdea = await ideas.POST(cli('/api/ideas', { title: 'An idea' }));
    expect(createdIdea.status).toBe(201);
    const ideaId = (await createdIdea.json()).idea.id;
    const ideaPath = `/api/ideas/${ideaId}`;
    const updatedIdea = await idea.PATCH(cli(ideaPath, { archived: true }, 'PATCH'), params(ideaId));
    expect(updatedIdea.status).toBe(200);
    const restoredIdea = await idea.PATCH(cli(ideaPath, { archived: false, as_user: true }, 'PATCH'), params(ideaId));
    expect(restoredIdea.status).toBe(200);
    expect((await ideaComments.POST(cli(`${ideaPath}/comments`, { text: 'Discuss this' }), params(ideaId))).status).toBe(201);
    const promoted = await ideaPromotion.POST(cli(`${ideaPath}/promote`, {}), params(ideaId));
    expect(promoted.status).toBe(200);
    expect((await promoted.json()).idea.activity).toEqual(expect.arrayContaining([
      expect.objectContaining({ summary: 'created the idea', actor: "owner's agent" }),
      expect.objectContaining({ summary: 'archived the idea', actor: "owner's agent" }),
      expect.objectContaining({ summary: 'restored the idea', actor: 'owner' }),
      expect.objectContaining({ text: 'Discuss this', actor: "owner's agent" }),
      expect.objectContaining({ summary: 'promoted the idea to a project', actor: "owner's agent" }),
    ]));
  });

  it('gates first sign-in on project creation and makes the creator its owner', async () => {
    const res = await setup.POST(request('/api/auth/setup', undefined, 'POST', {
      username: 'first', display_name: 'First Person', password: 'a-test-password',
    }));
    expect(res.status).toBe(201);
    const token = /^taskyard_session=([^;]+)/.exec(res.headers.get('set-cookie') ?? '')?.[1];
    expect(token).toBeTruthy();
    expect(readWebGate(token)).toEqual({ kind: 'first-project' });
    expect(middleware(request('/api/people', token)).status).toBe(403);
    expect(middleware(request('/api/tickets', token)).status).toBe(403);
    expect(middleware(request('/api/projects', token, 'POST')).headers.get('x-middleware-next')).toBe('1');
    const another = account('another');
    expect((await projects.POST(request('/api/projects', another, 'POST', { name: 'Not first' }))).status).toBe(403);
    const firstProject = await addProject(token!, 'First project');
    const gate = readWebGate(token);
    expect(gate).toMatchObject({ kind: 'app', person: { internalAccess: true, canCreateProject: true } });
    if (gate.kind !== 'app') throw new Error('Expected the project owner session');
    expect(getProjectRole(context.db, gate.person.id, firstProject)).toBe('owner');
    const secondProject = await addProject(token!, 'Second project');
    expect(getProjectRole(context.db, gate.person.id, secondProject)).toBe('owner');
  });

  it('summarizes open and triage tickets only in projects where the person is staff', async () => {
    const owner = account('owner', new Date(1_000));
    const guest = account('guest');
    const mixed = account('mixed');
    const work = await addProject(owner, 'Work');
    const reports = await addProject(owner, 'Reports');
    await grant(owner, work, 'mixed', 'member');
    await grant(owner, reports, 'mixed', 'guest');
    await grant(owner, reports, 'guest', 'guest');
    await report(owner, reports, 'Guest-only triage for mixed');

    const path = '/api/tickets/status-summary';
    const summary = async (token: string) => {
      const response = await ticketStatusSummary.GET(request(path, token));
      expect(response.status).toBe(200);
      return response.json();
    };
    expect((await ticketStatusSummary.GET(request(path))).status).toBe(401);
    expect((await ticketStatusSummary.GET(request(path, guest))).status).toBe(403);
    expect(await summary(owner)).toEqual({ hasTriage: true, hasOpen: true });
    expect(await summary(mixed)).toEqual({ hasTriage: false, hasOpen: false });

    const workTicket = await report(mixed, work, 'Work triage');
    expect(await summary(mixed)).toEqual({ hasTriage: true, hasOpen: true });
    const needsInfo = await ticket.PATCH(request('/api/tickets/id', mixed, 'PATCH', { status: 'waiting_for_info' }), params(workTicket));
    expect(needsInfo.status).toBe(200);
    expect(await summary(mixed)).toEqual({ hasTriage: false, hasOpen: true });
    const closed = await ticket.PATCH(request('/api/tickets/id', mixed, 'PATCH', { status: 'closed' }), params(workTicket));
    expect(closed.status).toBe(200);
    expect(await summary(mixed)).toEqual({ hasTriage: false, hasOpen: false });
    await grant(owner, work, 'mixed', 'guest');
    expect((await ticketStatusSummary.GET(request(path, mixed))).status).toBe(403);
  });

  it('matches ticket IDs and discussion text within the signed-in person’s current access', async () => {
    const owner = account('owner', new Date(1_000));
    const guest = account('guest');
    const mixed = account('mixed');
    const reports = await addProject(owner, 'Reports');
    const work = await addProject(owner, 'Work');
    const privateProject = await addProject(owner, 'Private');
    await grant(owner, reports, 'guest', 'guest');
    await grant(owner, reports, 'mixed', 'guest');
    await grant(owner, work, 'mixed', 'member');

    const sharedId = await report(owner, reports, 'Shared report');
    const workId = await report(owner, work, 'Work hummingbird');
    await report(owner, privateProject, 'Private hummingbird');
    const sharedTicket = (await (await ticket.GET(request('/api/tickets/id', guest), params(sharedId))).json()).ticket;
    const discussion = await comments.POST(request('/api/tickets/id/comments', owner, 'POST', {
      text: 'A hummingbird appeared.',
    }), params(sharedId));
    expect(discussion.status).toBe(201);
    const workTask = createTask(context.db, { project_id: work, title: 'Internal work hummingbird' });
    createTask(context.db, { project_id: reports, title: 'Internal reports hummingbird' });
    createIdea(context.db, 'owner', { title: 'Private owner hummingbird' });
    const mixedIdea = createIdea(context.db, 'mixed', { title: 'Private member hummingbird' });

    const urls = '/api/search?q=hummingbird&all_projects=1';
    const guestSearch = request(`${urls}&type=ticket`, guest);
    expect(middleware(guestSearch).headers.get('x-middleware-next')).toBe('1');
    expect((await (await search.GET(guestSearch)).json()).results).toEqual([
      expect.objectContaining({
        id: sharedId, type: 'ticket', project_id: reports, project_name: 'Reports',
        snippet: expect.arrayContaining([{ text: 'hummingbird', match: true }]),
      }),
    ]);
    expect((await search.GET(request(urls, guest))).status).toBe(403);
    expect((await search.GET(request('/api/search?q=hummingbird&type=idea', guest))).status).toBe(403);
    expect((await (await search.GET(request(`${urls}&type=all`, guest))).json()).results.map((entry: { id: string }) => entry.id))
      .toEqual([sharedId]);
    const mixedResults = (await (await search.GET(request(`${urls}&type=all`, mixed))).json()).results;
    expect(new Set(mixedResults.map((entry: { id: string }) => entry.id)))
      .toEqual(new Set([sharedId, workId, workTask.id, mixedIdea.id]));
    expect((await search.GET(request(`/api/search?q=hummingbird&type=ticket&project_id=${privateProject}`, mixed))).status).toBe(404);
    expect((await search.GET(request(`/api/search?q=hummingbird&project_id=${reports}`, mixed))).status).toBe(404);

    const cliToken = createSession(context.db, 'guest', { kind: 'cli', mustChangePassword: false }).token;
    const cliSearch = new NextRequest(`http://localhost/api/search?q=${sharedTicket.short_id.toLowerCase()}&type=ticket&project_id=${reports}`, {
      headers: { Authorization: `Bearer ${cliToken}` },
    });
    expect(middleware(cliSearch).headers.get('x-middleware-next')).toBe('1');
    expect((await (await search.GET(cliSearch)).json()).results[0]).toMatchObject({ id: sharedId });
    await grant(owner, reports, 'guest', null);
    expect((await (await search.GET(guestSearch)).json()).results).toEqual([]);
  });

  it('shares ticket discussions and scopes internal data and actions by project role', async () => {
    const owner = account('owner', new Date(1_000));
    const guest = account('guest');
    const mixed = account('mixed');
    const reports = await addProject(owner, 'Reports');
    const work = await addProject(owner, 'Work');
    const privateProject = await addProject(owner, 'Private');
    await grant(owner, reports, 'guest', 'guest');
    await grant(owner, reports, 'mixed', 'guest');
    await grant(owner, work, 'mixed', 'member');

    expect((await tickets.GET(request('/api/tickets'))).status).toBe(401);
    expect(middleware(request('/dashboard', guest)).headers.get('location')).toBe('http://localhost/tickets');
    expect(middleware(request('/api/people', guest)).status).toBe(403);
    expect(middleware(request('/api/people', mixed)).status).toBe(403);
    expect((await projects.POST(request('/api/projects', mixed, 'POST', { name: 'Unauthorized' }))).status).toBe(403);
    expect((await project.PATCH(request('/api/projects/id', mixed, 'PATCH', { name: 'Unauthorized' }), params(work))).status).toBe(404);

    const guestList = await (await tickets.GET(request('/api/tickets', guest))).json();
    expect(guestList.projects).toEqual([{ id: reports, name: 'Reports', role: 'guest' }]);
    const forgedPriority = await tickets.POST(request('/api/tickets', guest, 'POST', {
      project_id: reports, title: 'Forged priority', description: 'A report.', type: 'feature', priority: 'critical',
    }));
    expect(forgedPriority.status).toBe(403);
    const docsReport = await tickets.POST(request('/api/tickets', guest, 'POST', {
      project_id: reports, title: 'Docs report', description: 'A report.', type: 'documentation',
    }));
    expect(docsReport.status).toBe(201);
    expect((await docsReport.json()).ticket).toMatchObject({
      short_id: 'TKT-1', type: 'documentation', priority: null, status: 'waiting_for_triage',
    });
    const reportId = await report(guest, reports, 'Bug posted by Guest');
    const privateId = await report(owner, privateProject, 'Private ticket');
    const privateTicket = (await (await ticket.GET(request('/api/tickets/id', owner), params(privateId))).json()).ticket;
    expect(privateTicket.short_id).toBe('TKT-3');
    expect((await ticket.GET(request('/api/tickets/id', mixed), params(privateId))).status).toBe(404);
    expect((await ticket.GET(request('/api/tickets/TKT-3', mixed), params('TKT-3'))).status).toBe(404);
    expect((await tickets.GET(request(`/api/tickets?project_id=${privateProject}`, mixed))).status).toBe(404);
    for (const fields of [{ status: 'closed' }, { type: 'feature' }, { priority: 'high' }, { priority: null }]) {
      expect((await ticket.PATCH(request('/api/tickets/id', mixed, 'PATCH', fields), params(reportId))).status).toBe(403);
    }
    expect((await ticketTask.POST(request('/api/tickets/id/task', mixed, 'POST'), params(reportId))).status).toBe(403);
    const secondGuestComment = await comments.POST(request('/api/tickets/TKT-2/comments', mixed, 'POST', { text: 'I see it too.' }), params('TKT-2'));
    expect(secondGuestComment.status).toBe(201);
    const ownerComment = await comments.POST(request('/api/tickets/id/comments', owner, 'POST', { text: 'Thanks for the report.' }), params(reportId));
    expect(ownerComment.status).toBe(201);

    const workTask = createTask(context.db, { project_id: work, title: 'Visible needle' });
    const privateTask = createTask(context.db, { project_id: privateProject, title: 'Private needle' });
    const submitted = await tickets.POST(request('/api/tickets', owner, 'POST', {
      project_id: work, title: 'Work report', description: 'A report.', type: 'feature', priority: 'high',
    }));
    expect(submitted.status).toBe(201);
    const workReport = (await submitted.json()).ticket;
    expect(workReport).toMatchObject({ type: 'feature', priority: 'high' });
    const submittedWithoutPriority = await tickets.POST(request('/api/tickets', mixed, 'POST', {
      project_id: work, title: 'Unprioritized report', description: 'A report.', type: 'feature', priority: null,
    }));
    expect(submittedWithoutPriority.status).toBe(201);
    expect((await submittedWithoutPriority.json()).ticket.priority).toBeNull();
    for (const fields of [{ type: 'thought' }, { priority: 'urgent' }, { status: 'planned' }]) {
      expect((await ticket.PATCH(request('/api/tickets/id', mixed, 'PATCH', fields), params(workReport.id))).status).toBe(400);
    }
    const memberTriage = await ticket.PATCH(request('/api/tickets/id', mixed, 'PATCH', {
      status: 'closed', type: 'documentation', priority: 'low', task_id: workTask.short_id,
    }), params(workReport.id));
    expect((await memberTriage.json()).ticket).toMatchObject({
      status: 'closed', type: 'documentation', priority: 'low', task: { id: workTask.id },
    });
    const cleared = await ticket.PATCH(request('/api/tickets/id', mixed, 'PATCH', { priority: null }), params(workReport.id));
    expect(cleared.status).toBe(200);
    expect((await cleared.json()).ticket.priority).toBeNull();
    const crossLink = await ticket.PATCH(request('/api/tickets/id', owner, 'PATCH', { task_id: workTask.short_id }), params(reportId));
    expect(crossLink.status).toBe(404);
    const triaged = await ticket.PATCH(request('/api/tickets/id', owner, 'PATCH', {
      type: 'documentation', priority: 'high',
    }), params(reportId));
    expect(triaged.status).toBe(200);
    const created = await ticketTask.POST(request('/api/tickets/id/task', owner, 'POST'), params(reportId));
    expect(created.status).toBe(201);
    const createdTicket = (await created.json()).ticket;
    expect(createdTicket).toMatchObject({ short_id: 'TKT-2', status: 'waiting_for_triage', task: { title: 'Bug posted by Guest' } });
    expect((await ticketTask.POST(request('/api/tickets/id/task', owner, 'POST'), params(reportId))).status).toBe(409);

    const anotherReport = await report(mixed, reports, 'Another report');
    const link = await ticket.PATCH(request('/api/tickets/id', owner, 'PATCH', {
      task_id: createdTicket.task.short_id, status: 'backlog',
    }), params(anotherReport));
    expect((await link.json()).ticket).toMatchObject({ status: 'backlog', task: createdTicket.task });
    for (const status of ['waiting_for_info', 'ready', 'in_progress']) {
      const updated = await ticket.PATCH(request('/api/tickets/id', owner, 'PATCH', { status }), params(anotherReport));
      expect(updated.status).toBe(200);
      expect((await updated.json()).ticket).toMatchObject({ status, task: createdTicket.task });
    }
    expect(getTaskById(context.db, createdTicket.task.id)).toMatchObject({
      status: 'open', task_type: 'documentation', priority: 'high',
    });
    const guestView = (await (await ticket.GET(request('/api/tickets/id', guest), params(reportId))).json()).ticket;
    expect(guestView.comments.map((comment: { author: string }) => comment.author)).toEqual(['mixed', 'owner']);
    expect(guestView).not.toHaveProperty('task');
    expect(guestView).toMatchObject({ status: 'waiting_for_triage', type: 'documentation', priority: 'high' });

    const allTickets = (await (await tickets.GET(request('/api/tickets?all_projects=1', mixed))).json()).tickets;
    expect(new Set(allTickets.map((entry: { project_id: string }) => entry.project_id))).toEqual(new Set([reports, work]));
    expect(allTickets.find((entry: { id: string }) => entry.id === reportId)).not.toHaveProperty('task');

    const login = startCliLogin(context.db);
    const approval = request('/api/auth/cli/approve', guest, 'POST', { code: login.code });
    expect(middleware(approval).headers.get('x-middleware-next')).toBe('1');
    expect((await approveCli.POST(approval)).status).toBe(200);
    const session = pollCliLogin(context.db, login.secret);
    if (session.status !== 'approved') throw new Error('Expected an approved Guest terminal session');
    const cliRequest = (path: string, method = 'GET', body?: object, token = session.token) => new NextRequest(`http://localhost${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const shortIdRequest = cliRequest('/api/tickets/tkt-2');
    expect(middleware(shortIdRequest).headers.get('x-middleware-next')).toBe('1');
    const byShortId = await ticket.GET(shortIdRequest, params('tkt-2'));
    expect(byShortId.status).toBe(200);
    expect((await byShortId.json()).ticket).toEqual(guestView);
    expect((await ticket.GET(cliRequest('/api/tickets/TKT-3'), params('TKT-3'))).status).toBe(404);
    expect(middleware(cliRequest('/api/tasks')).status).toBe(403);
    const commentRequest = cliRequest('/api/tickets/TKT-2/comments', 'POST', { text: 'Comment from the terminal.' });
    expect(middleware(commentRequest).headers.get('x-middleware-next')).toBe('1');
    const commented = await comments.POST(commentRequest, params('TKT-2'));
    expect(commented.status).toBe(201);
    expect((await commented.json()).ticket.comments.at(-1)).toMatchObject({
      author: "guest's agent", text: 'Comment from the terminal.',
    });
    const personalComment = await comments.POST(cliRequest('/api/tickets/TKT-2/comments', 'POST', {
      text: 'Personal comment from the terminal.', as_user: true,
    }), params('TKT-2'));
    expect(personalComment.status).toBe(201);
    const guestDiscussion = (await personalComment.json()).ticket.comments;
    expect(guestDiscussion.at(-1)).toMatchObject({ author: 'guest', text: 'Personal comment from the terminal.' });
    const guestUpdate = await ticket.PATCH(cliRequest('/api/tickets/TKT-2', 'PATCH', {
      type: 'feature', status: 'backlog', priority: 'low',
    }), params('TKT-2'));
    expect(guestUpdate.status).toBe(403);

    const memberToken = createSession(context.db, 'mixed', { kind: 'cli', mustChangePassword: false }).token;
    const memberUpdate = await ticket.PATCH(cliRequest(`/api/tickets/${workReport.short_id}`, 'PATCH', {
      type: 'feature', status: 'in_progress', priority: 'critical',
    }, memberToken), params(workReport.short_id));
    expect(memberUpdate.status).toBe(200);
    expect((await memberUpdate.json()).ticket).toMatchObject({
      type: 'feature', status: 'in_progress', priority: 'critical',
    });
    const cliSessionId = personFromToken(context.db, session.token)!.sessionId;
    const revokeRequest = request(`/api/auth/cli/sessions/${cliSessionId}`, guest, 'DELETE');
    expect(middleware(revokeRequest).headers.get('x-middleware-next')).toBe('1');
    expect((await revokeCli.DELETE(revokeRequest, params(cliSessionId))).status).toBe(200);
    expect((await ticket.GET(cliRequest('/api/tickets/TKT-2'), params('TKT-2'))).status).toBe(401);

    const internalProjects = (await (await projects.GET(request('/api/projects', mixed))).json()).projects;
    expect(internalProjects.map((entry: { id: string }) => entry.id)).toEqual([work]);
    const taskList = (await (await tasks.GET(request('/api/tasks', mixed))).json()).tasks;
    expect(taskList.map((entry: { id: string }) => entry.id)).toEqual([workTask.id]);
    expect((await task.GET(request('/api/tasks/id', mixed), params(createdTicket.task.short_id))).status).toBe(404);
    expect((await task.GET(request('/api/tasks/id', mixed), params(privateTask.id))).status).toBe(404);
    expect((await taskStream.GET(request(`/api/tasks/stream?project_id=${reports}`, mixed))).status).toBe(404);
    const results = await (await search.GET(request('/api/search?q=needle&all_projects=1', mixed))).json();
    expect(results.results.map((entry: { id: string }) => entry.id)).toEqual([workTask.id]);
    context.db.insert(threads).values({ id: 'report-thread', projectId: reports, agentType: 'stub', branch: 'main', prompt: 'Internal' }).run();
    expect((await thread.GET(request('/api/threads/id', mixed), params('report-thread'))).status).toBe(404);

    await grant(owner, reports, 'mixed', null);
    expect((await ticket.GET(request('/api/tickets/id', mixed), params(reportId))).status).toBe(404);
    const history = (await (await ticket.GET(request('/api/tickets/id', guest), params(reportId))).json()).ticket;
    expect(history.comments).toEqual(guestDiscussion);

    const stream = await taskStream.GET(request(`/api/tasks/stream?project_id=${work}`, mixed));
    const reader = stream.body!.getReader();
    expect((await reader.read()).done).toBe(false);
    await grant(owner, work, 'mixed', 'guest');
    expect((await reader.read()).done).toBe(true);
  });
});
