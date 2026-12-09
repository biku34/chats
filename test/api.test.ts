import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/server/app';
import { env } from '../src/server/config/env';
import { setCacheClient } from '../src/server/lib/cache';
import { Task } from '../src/server/models';
import { setAssetFetcher } from '../src/server/modules/uploads/cloudinary';

const app = createApp();
let server: Server;
let url: string;
const streams: AbortController[] = [];
/** Every task needs a deadline. */
const DUE = new Date(Date.now() + 86_400_000).toISOString();

async function client(name: string) {
  const agent = request.agent(app);
  const csrf: string = (await agent.get('/api/v1/auth/csrf')).body.csrfToken;
  const call = (method: 'get' | 'post' | 'patch' | 'delete', path: string) =>
    agent[method](`/api/v1${path}`).set('x-csrf-token', csrf);
  const email = `${name}@${name}.test`;
  const res = await call('post', '/auth/register').send({ name, email, password: 'test-password-1' });
  expect(res.status).toBe(201);
  return { agent, call, email, id: res.body.user.id as string };
}
type Client = Awaited<ReturnType<typeof client>>;

/** Opens a live event stream with the client's cookies and collects what arrives. */
async function streamFor(c: Client, query: string) {
  const login = await c.call('post', '/auth/login').send({ email: c.email, password: 'test-password-1' });
  const cookie = ([] as string[]).concat(login.headers['set-cookie'] ?? []).map((v) => v.split(';')[0]).join('; ');
  const abort = new AbortController();
  streams.push(abort);
  const res = await fetch(`${url}/api/v1/stream?${query}`, { headers: { cookie }, signal: abort.signal });
  const events: { event: string; payload: any }[] = [];
  void (async () => {
    const decoder = new TextDecoder();
    let buffer = '';
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      buffer += decoder.decode(chunk, { stream: true });
      const blocks = buffer.split(String.fromCharCode(10, 10));
      buffer = blocks.pop()!;
      for (const block of blocks) {
        const line = block.split(String.fromCharCode(10)).find((l) => l.startsWith('data: '));
        if (line) events.push(JSON.parse(line.slice(6)));
      }
    }
  })().catch(() => {});
  const next = (name: string) =>
    vi.waitFor(() => {
      const found = events.find((e) => e.event === name);
      if (!found) throw new Error(`no ${name} yet`);
      return found.payload;
    }, { timeout: 5000 });
  const joined: string[] = await next('ready');
  return { events, next, joined };
}

let owner: Client, member: Client, viewer: Client, outsider: Client;
let workspaceId: string, projectId: string, taskId: string;

async function invite(who: Client, role: string) {
  const res = await owner.call('post', `/workspaces/${workspaceId}/invites`).send({ email: who.email, role });
  expect(res.status).toBe(201);
  const token = res.body.inviteUrl.split('/').pop();
  expect((await who.call('post', `/invites/${token}/accept`)).status).toBe(200);
}

beforeAll(async () => {
  if (!/_test(\?|$)/.test(env.MONGODB_URI)) throw new Error('Tests drop the database: its name must end in _test');
  await mongoose.connect(env.MONGODB_URI);
  await mongoose.connection.dropDatabase();
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  setAssetFetcher(async (publicId, kind) => ({
    secure_url: `https://res.cloudinary.com/test-cloud/${publicId}`,
    bytes: publicId.endsWith('huge') ? 50_000_000 : 1000,
    // iPhone recordings come back from Cloudinary with an unusual format and a meaningless duration.
    format: publicId.endsWith('iphone') ? 'mov' : kind === 'image' ? 'png' : 'webm',
    ...(publicId.endsWith('iphone') ? { duration: 99_999 } : {}),
  }));
  server = createServer(app);
  await new Promise<void>((r) => server.listen(0, r));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  owner = await client('owner');
  member = await client('member');
  viewer = await client('viewer');
  outsider = await client('outsider');
  workspaceId = (await owner.call('post', '/workspaces').send({ name: 'Acme' })).body.workspace.id;
  projectId = (await owner.call('post', `/workspaces/${workspaceId}/projects`).send({ name: 'Chats', key: 'cht' })).body.project.id;
  await invite(member, 'member');
  await invite(viewer, 'viewer');
});

afterAll(async () => {
  streams.forEach((s) => s.abort());
  server.closeAllConnections();
  await new Promise<void>((r) => server.close(() => r()));
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

describe('auth', () => {
  it('rejects state changes without a CSRF token', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({ email: owner.email, password: 'test-password-1' });
    expect(res.status).toBe(403);
  });

  it('signs in with just the name before the @', async () => {
    const guest = await client('guest');
    expect((await guest.call('post', '/auth/login').send({ email: 'owner', password: 'test-password-1' })).status).toBe(200);
    expect((await guest.call('post', '/auth/login').send({ email: 'owner', password: 'nope-nope' })).status).toBe(401);
    expect((await guest.call('post', '/auth/login').send({ email: 'own.r', password: 'test-password-1' })).status).toBe(401);
  });

  it('rejects wrong passwords and short passwords', async () => {
    expect((await outsider.call('post', '/auth/login').send({ email: owner.email, password: 'nope-nope' })).status).toBe(401);
    const res = await outsider.call('post', '/auth/register').send({ name: 'x', email: 'x@example.test', password: 'short' });
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rotates refresh tokens and refuses a used one', async () => {
    const agent = request.agent(app);
    const csrf = (await agent.get('/api/v1/auth/csrf')).body.csrfToken;
    const login = await agent
      .post('/api/v1/auth/login')
      .set('x-csrf-token', csrf)
      .send({ email: owner.email, password: 'test-password-1' });
    const old = ([] as string[]).concat(login.headers['set-cookie'] ?? []).find((c) => c.startsWith('refresh='))!.split(';')[0]!;
    expect((await agent.post('/api/v1/auth/refresh').set('x-csrf-token', csrf)).status).toBe(204);
    const replay = await request(app).post('/api/v1/auth/refresh').set('x-csrf-token', csrf).set('Cookie', [`csrf=${csrf}`, old]);
    expect(replay.status).toBe(401);
  });
});

describe('tasks and permissions', () => {
  it('numbers task keys per project, including concurrent creates', async () => {
    const results = await Promise.all(
      ['one', 'two', 'three'].map((title) => owner.call('post', `/projects/${projectId}/tasks`).send({ dueDate: DUE, title })),
    );
    expect(results.map((r) => r.body.task.key).sort()).toEqual(['CHT-1', 'CHT-2', 'CHT-3']);
    expect(results[0]!.body.task).toMatchObject({ priority: 'medium', status: 'todo' });
  });

  it('pushes new tasks with attachments to other viewers of the project', async () => {
    const live = await streamFor(viewer, `project=${projectId}`);
    expect(live.joined).toEqual([`project:${projectId}`]);
    expect((await member.call('post', `/projects/${projectId}/tasks`).send({ dueDate: DUE, title: 'no' })).status).toBe(403);
    const res = await owner.call('post', `/projects/${projectId}/tasks`).send({ dueDate: DUE,
      title: 'Login button misaligned',
      priority: 'high',
      images: [{ url: 'https://example.test/a', publicId: `sam/${workspaceId}/photos/a` }],
      voiceNotes: [{ url: 'https://example.test/v', publicId: `sam/${workspaceId}/voice-notes/v`, duration: 42 }],
    });
    expect(res.status).toBe(201);
    taskId = res.body.task.id;
    expect(res.body.task.voiceNotes[0].duration).toBe(42);
    expect((await live.next('task:created')).id).toBe(taskId);
  });

  it('accepts an iPhone voice note, trusting the recorder’s length, but not one over 30 minutes', async () => {
    const send = (duration: number) => owner.call('post', `/projects/${projectId}/tasks`).send({
      dueDate: DUE, title: 'voice', voiceNotes: [{ url: 'https://example.test/v', publicId: `sam/${workspaceId}/voice-notes/iphone`, duration }],
    });
    const ok = await send(70);
    expect(ok.status).toBe(201);
    expect(ok.body.task.voiceNotes[0].duration).toBe(70);
    expect((await send(15 * 60)).status).toBe(201);
    expect((await send(31 * 60)).status).toBe(400);
  });

  it('holds several voice notes, in order, and lets them be added and removed', async () => {
    const note = (n: string, duration: number) => ({ url: `https://example.test/${n}`, publicId: `sam/${workspaceId}/voice-notes/${n}`, duration });
    const made = await owner.call('post', `/projects/${projectId}/tasks`).send({
      dueDate: DUE, title: 'several', voiceNotes: [note('one', 10), note('two', 20)],
    });
    expect(made.status).toBe(201);
    expect(made.body.task.voiceNotes.map((v: any) => v.duration)).toEqual([10, 20]);
    const id = made.body.task.id;

    const added = await owner.call('patch', `/tasks/${id}`).send({ voiceNotes: [...made.body.task.voiceNotes, note('three', 30)] });
    expect(added.status).toBe(200);
    expect(added.body.task.voiceNotes).toHaveLength(3);

    const removed = await owner.call('patch', `/tasks/${id}`).send({ voiceNotes: added.body.task.voiceNotes.filter((v: any) => !v.publicId.endsWith('/two')) });
    expect(removed.body.task.voiceNotes.map((v: any) => v.duration)).toEqual([10, 30]);

    const tooMany = Array.from({ length: 11 }, (_, i) => note(`n${i}`, 5));
    expect((await owner.call('post', `/projects/${projectId}/tasks`).send({ dueDate: DUE, title: 'too many', voiceNotes: tooMany })).status).toBe(400);
  });

  it('still reads a task saved with the single voice note of earlier versions', async () => {
    const made = await owner.call('post', `/projects/${projectId}/tasks`).send({ dueDate: DUE, title: 'old style' });
    const id = made.body.task.id;
    await mongoose.connection.collection('tasks').updateOne(
      { _id: new mongoose.Types.ObjectId(id) },
      { $set: { voiceNote: { url: 'https://example.test/old', publicId: `sam/${workspaceId}/voice-notes/old`, duration: 7 } } },
    );
    const read = await owner.call('get', `/tasks/${id}`);
    expect(read.body.task.voiceNotes.map((v: any) => v.duration)).toEqual([7]);
    const more = await owner.call('patch', `/tasks/${id}`).send({
      voiceNotes: [...read.body.task.voiceNotes, { url: 'https://example.test/new', publicId: `sam/${workspaceId}/voice-notes/new`, duration: 9 }],
    });
    expect(more.body.task.voiceNotes.map((v: any) => v.duration)).toEqual([7, 9]);
  });

  it('requires a deadline and records when work is finished', async () => {
    const none = await owner.call('post', `/projects/${projectId}/tasks`).send({ title: 'no deadline' });
    expect(none.status).toBe(400);
    expect(none.body.error.message).toMatch(/deadline/i);
    const past = new Date(Date.now() - 2 * 86_400_000).toISOString();
    const task = (await owner.call('post', `/projects/${projectId}/tasks`).send({ title: 'late one', dueDate: past, assignees: [member.id] })).body.task;
    expect(task.doneAt).toBeNull();
    const done = (await member.call('patch', `/tasks/${task.id}/move`).send({ status: 'done' })).body.task;
    expect(new Date(done.doneAt).getTime()).toBeGreaterThan(new Date(past).getTime());
    expect((await owner.call('patch', `/tasks/${task.id}`).send({ dueDate: null })).status).toBe(400);
  });

  it('lets the admin delete a task, but not the person it is assigned to', async () => {
    const task = (await owner.call('post', `/projects/${projectId}/tasks`).send({ dueDate: DUE, title: 'to delete', assignees: [member.id] })).body.task;
    expect((await member.call('delete', `/tasks/${task.id}`)).status).toBe(403);
    expect((await owner.call('delete', `/tasks/${task.id}`)).status).toBe(204);
    const dash = (await owner.call('get', `/workspaces/${workspaceId}/dashboard`)).body;
    expect([...dash.open, ...dash.done].some((t: any) => t.id === task.id)).toBe(false);
  });

  it('loads the dashboard in one request, with members seeing only their own work', async () => {
    const forOwner = (await owner.call('get', `/workspaces/${workspaceId}/dashboard`)).body;
    expect(forOwner.project.id).toBe(projectId);
    expect(forOwner.members.length).toBeGreaterThan(1);
    expect(forOwner.open.length + forOwner.done.length).toBeGreaterThan(0);
    const forMember = (await member.call('get', `/workspaces/${workspaceId}/dashboard`)).body;
    expect([...forMember.open, ...forMember.done].every((t: any) => t.assignees.includes(member.id))).toBe(true);
    const page = (await owner.call('get', `/projects/${projectId}/tasks?state=done&sort=updated&limit=1`)).body;
    expect(page.tasks.every((t: any) => t.status === 'done')).toBe(true);
  });

  it('rejects attachments from another folder or over the size limit', async () => {
    for (const publicId of ['sam/000000000000000000000000/photos/a', `sam/${workspaceId}/photos/huge`]) {
      const res = await owner
        .call('post', `/projects/${projectId}/tasks`)
        .send({ dueDate: DUE, title: 'bad', images: [{ url: 'https://example.test/a', publicId }] });
      expect(res.status).toBe(400);
    }
  });

  it('keeps viewers read-only and hides the workspace from outsiders', async () => {
    expect((await viewer.call('post', `/projects/${projectId}/tasks`).send({ dueDate: DUE, title: 'no' })).status).toBe(403);
    expect((await viewer.call('post', `/tasks/${taskId}/messages`).send({ type: 'text', text: 'no' })).status).toBe(403);
    expect((await viewer.call('get', `/tasks/${taskId}`)).status).toBe(200);
    for (const path of [`/tasks/${taskId}`, `/projects/${projectId}/tasks`, `/tasks/${taskId}/messages`, `/workspaces/${workspaceId}/members`]) {
      expect((await outsider.call('get', path)).status).toBe(404);
    }
    expect((await outsider.call('post', '/uploads/sign').send({ kind: 'image', workspaceId })).status).toBe(404);
    expect((await streamFor(outsider, `task=${taskId}&project=${projectId}`)).joined).toEqual([]);
  });

  it('lets members edit only their own tasks, but move tasks assigned to them', async () => {
    const other = (await owner.call('post', `/projects/${projectId}/tasks`).send({ dueDate: DUE, title: 'owners task' })).body.task;
    expect((await member.call('patch', `/tasks/${other.id}`).send({ title: 'hijack' })).status).toBe(403);
    expect((await member.call('patch', `/tasks/${other.id}/move`).send({ status: 'done' })).status).toBe(403);
    await owner.call('patch', `/tasks/${other.id}`).send({ assignees: [member.id] });
    expect((await owner.call('patch', `/tasks/${other.id}/move`).send({ status: 'done' })).status).toBe(403);
    expect((await member.call('patch', `/tasks/${other.id}/move`).send({ status: 'done' })).status).toBe(200);
    expect((await owner.call('patch', `/tasks/${other.id}/move`).send({ status: 'todo' })).status).toBe(200);
    const notes = (await member.call('get', '/notifications')).body.notifications;
    expect(notes.some((n: any) => n.type === 'assigned' && n.taskId === other.id)).toBe(true);
  });

  it('orders cards within a column and logs status moves', async () => {
    const make = async (title: string) =>
      (await owner.call('post', `/projects/${projectId}/tasks`).send({ dueDate: DUE, title, status: 'backlog' })).body.task;
    const a = await make('A');
    const b = await make('B');
    await owner.call('patch', `/tasks/${b.id}/move`).send({ status: 'backlog', beforeId: a.id });
    const list = (await owner.call('get', `/projects/${projectId}/tasks?status=backlog`)).body.tasks;
    expect(list.map((t: any) => t.title)).toEqual(['B', 'A']);
    await owner.call('patch', `/tasks/${a.id}/move`).send({ status: 'in_progress' });
    const activity = (await owner.call('get', `/tasks/${a.id}/activity`)).body.activity;
    expect(activity[0]).toMatchObject({ action: 'status', from: 'Backlog', to: 'In Progress' });
    const thread = (await owner.call('get', `/tasks/${a.id}/messages`)).body.messages;
    expect(thread.at(-1)).toMatchObject({ type: 'system', text: 'Status moved to In Progress' });
  });

  it('filters and searches, treating search text literally', async () => {
    const high = (await owner.call('get', `/projects/${projectId}/tasks?priority=high`)).body.tasks;
    expect(high.map((t: any) => t.id)).toEqual([taskId]);
    expect((await owner.call('get', `/projects/${projectId}/tasks?q=misalign`)).body.tasks).toHaveLength(1);
    expect((await owner.call('get', `/projects/${projectId}/tasks?q=.*`)).body.tasks).toHaveLength(0);
    const stats = (await owner.call('get', `/projects/${projectId}/stats`)).body.stats;
    expect(stats.byPriority.high).toBe(1);
  });
});

/** A stand-in for Redis that keeps values in memory, so the cache can be exercised without a network. */
function fakeRedis() {
  const store = new Map<string, unknown>();
  return {
    store,
    pipeline() {
      const keys: string[] = [];
      const batch = { get: (key: string) => { keys.push(key); return batch; }, exec: async () => keys.map((k) => store.get(k) ?? null) };
      return batch;
    },
    set: async (key: string, value: unknown) => { store.set(key, JSON.parse(JSON.stringify(value))); },
    incr: async (key: string) => { const next = Number(store.get(key) ?? 0) + 1; store.set(key, next); return next; },
    expire: async () => 1,
  };
}

describe('read cache', () => {
  const cache = fakeRedis();
  const dashboard = async (who: Client) => (await who.call('get', `/workspaces/${workspaceId}/dashboard`)).body;
  const reads = () => vi.spyOn(Task, 'find');

  beforeAll(() => setCacheClient(cache));
  afterAll(() => setCacheClient(null));

  it('serves the dashboard from the cache until something changes', async () => {
    await dashboard(owner);
    const spy = reads();
    const again = await dashboard(owner);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();

    const made = await owner.call('post', `/projects/${projectId}/tasks`).send({ dueDate: DUE, title: 'cache fresh', assignees: [member.id] });
    const after = await dashboard(owner);
    expect(after.open.length).toBe(again.open.length + 1);
    expect(after.open.some((t: any) => t.id === made.body.task.id)).toBe(true);
  });

  it('shows a change at once, whoever makes it', async () => {
    const made = await owner.call('post', `/projects/${projectId}/tasks`).send({ dueDate: DUE, title: 'cache move', assignees: [member.id] });
    const id = made.body.task.id;
    await dashboard(owner);
    await dashboard(member);

    expect((await member.call('patch', `/tasks/${id}/move`).send({ status: 'done' })).status).toBe(200);
    expect((await dashboard(owner)).done.some((t: any) => t.id === id)).toBe(true);
    expect((await dashboard(member)).open.some((t: any) => t.id === id)).toBe(false);

    expect((await owner.call('patch', `/tasks/${id}`).send({ title: 'cache renamed' })).status).toBe(200);
    expect((await dashboard(owner)).done.find((t: any) => t.id === id).title).toBe('cache renamed');

    expect((await owner.call('delete', `/tasks/${id}`)).status).toBe(204);
    expect((await dashboard(owner)).done.some((t: any) => t.id === id)).toBe(false);
  });

  it('keeps a separate copy for each member, so nobody sees another person’s work', async () => {
    const mine = await owner.call('post', `/projects/${projectId}/tasks`).send({ dueDate: DUE, title: 'cache mine', assignees: [member.id] });
    const owners = await dashboard(owner);
    const members = await dashboard(member);
    expect(owners.open.some((t: any) => t.id === mine.body.task.id)).toBe(true);
    expect(members.open.every((t: any) => t.assignees.includes(member.id))).toBe(true);
    // Cached copies, read back in the other order, must not leak across people.
    expect((await dashboard(member)).open.length).toBe(members.open.length);
    expect((await dashboard(owner)).open.length).toBe(owners.open.length);
    expect(owners.open.length).toBeGreaterThan(members.open.length);
  });

  it('drops a removed member from cached tasks and from the member list', async () => {
    const temp = await client('temp');
    await invite(temp, 'member');
    const made = await owner.call('post', `/projects/${projectId}/tasks`).send({ dueDate: DUE, title: 'cache temp', assignees: [temp.id] });
    const before = await dashboard(owner);
    expect(before.members.some((m: any) => m.userId === temp.id)).toBe(true);
    expect(before.open.find((t: any) => t.id === made.body.task.id).assignees).toEqual([temp.id]);

    expect((await owner.call('delete', `/workspaces/${workspaceId}/members/${temp.id}`)).status).toBe(204);
    const after = await dashboard(owner);
    expect(after.members.some((m: any) => m.userId === temp.id)).toBe(false);
    expect(after.open.find((t: any) => t.id === made.body.task.id).assignees).toEqual([]);
  });

  it('adds a new member to the cached list', async () => {
    await dashboard(owner);
    const fresh = await client('fresh');
    await invite(fresh, 'member');
    expect((await dashboard(owner)).members.some((m: any) => m.userId === fresh.id)).toBe(true);
  });
});

describe('thread', () => {
  it('delivers messages live and notifies mentioned members only', async () => {
    const live = await streamFor(owner, `task=${taskId}`);
    const res = await member
      .call('post', `/tasks/${taskId}/messages`)
      .send({ type: 'text', text: 'ping @owner', mentions: [owner.id, outsider.id] });
    expect(res.status).toBe(201);
    expect(res.body.message.mentions).toEqual([owner.id]);
    expect((await live.next('message:new')).text).toBe('ping @owner');
    expect((await live.next('notification:new')).type).toBe('mentioned');
  });

  it('paginates 50 at a time and soft-deletes', async () => {
    for (let i = 0; i < 55; i++) await owner.call('post', `/tasks/${taskId}/messages`).send({ type: 'text', text: `m${i}` });
    const first = (await owner.call('get', `/tasks/${taskId}/messages`)).body;
    expect(first.messages).toHaveLength(50);
    const second = (await owner.call('get', `/tasks/${taskId}/messages?cursor=${first.nextCursor}`)).body;
    expect(second.messages.length).toBeGreaterThan(0);
    const target = first.messages.at(-1);
    expect((await member.call('delete', `/messages/${target.id}`)).status).toBe(403);
    expect((await owner.call('delete', `/messages/${target.id}`)).status).toBe(204);
    const after = (await owner.call('get', `/tasks/${taskId}/messages`)).body.messages.at(-1);
    expect(after).toMatchObject({ id: target.id, text: '' });
    expect(after.deletedAt).not.toBeNull();
  });

  it('cuts off a removed member, including live updates', async () => {
    const live = await streamFor(member, `task=${taskId}`);
    expect((await owner.call('delete', `/workspaces/${workspaceId}/members/${member.id}`)).status).toBe(204);
    await live.next('access:changed');
    await owner.call('post', `/tasks/${taskId}/messages`).send({ type: 'text', text: 'private' });
    await new Promise((r) => setTimeout(r, 1200));
    expect(live.events.filter((e) => e.event === 'message:new')).toEqual([]);
    expect((await member.call('get', `/tasks/${taskId}`)).status).toBe(404);
    expect((await member.call('get', '/notifications')).body.notifications).toHaveLength(0);
  });
});

describe('company directory', () => {
  const register = async (email: string, extra: object = {}) => {
    const agent = request.agent(app);
    const csrf = (await agent.get('/api/v1/auth/csrf')).body.csrfToken;
    const call = (method: 'get' | 'post', path: string) => agent[method](`/api/v1${path}`).set('x-csrf-token', csrf);
    const res = await call('post', '/auth/register').send({ name: email.split('@')[0], email, password: 'test-password-1', ...extra });
    return { call, res };
  };

  it('locks a claimed domain and lets its admin create and add colleagues', async () => {
    const boss = await register('boss@corp.test');
    expect(boss.res.status).toBe(201);
    expect((await register('intruder@corp.test')).res.status).toBe(403);
    const ws = (await boss.call('post', '/workspaces').send({ name: 'Corp' })).body.workspace.id;

    const made = await boss.call('post', `/workspaces/${ws}/teammates`).send({ name: 'Dev', email: 'dev@corp.test', role: 'member' });
    expect(made.status).toBe(201);
    const dev = await register('someone@elsewhere.test');
    expect((await dev.call('post', '/auth/login').send({ email: 'dev@corp.test', password: made.body.password })).status).toBe(200);

    const directory = (await boss.call('get', `/workspaces/${ws}/directory`)).body;
    expect(directory.domain).toBe('corp.test');
    expect(directory.people.map((p: any) => [p.email, p.member])).toEqual([['boss@corp.test', true], ['dev@corp.test', true]]);

    const other = (await boss.call('post', '/workspaces').send({ name: 'Second' })).body.workspace.id;
    const devId = directory.people[1].userId;
    expect((await boss.call('post', `/workspaces/${other}/members`).send({ userId: devId, role: 'member' })).status).toBe(204);
    expect((await boss.call('post', `/workspaces/${other}/members`).send({ userId: outsider.id, role: 'member' })).status).toBe(403);
    const foreign = await boss.call('post', `/workspaces/${ws}/teammates`).send({ name: 'x', email: 'x@elsewhere.test', role: 'member' });
    expect(foreign.status).toBe(403);
  });

  it('admits an invited colleague, but not through an outsider’s invitation', async () => {
    const token = (url: string) => url.split('/').pop()!;
    const theirs = await outsider.call('post', '/workspaces').send({ name: 'Trap' });
    const bad = await outsider.call('post', `/workspaces/${theirs.body.workspace.id}/invites`).send({ email: 'spy@corp.test', role: 'member' });
    expect((await register('spy@corp.test', { invite: token(bad.body.inviteUrl) })).res.status).toBe(403);

    const boss = await register('x@nobody.test');
    await boss.call('post', '/auth/login').send({ email: 'boss@corp.test', password: 'test-password-1' });
    const ws = (await boss.call('get', '/workspaces')).body.workspaces[0].id;
    const good = await boss.call('post', `/workspaces/${ws}/invites`).send({ email: 'new@corp.test', role: 'member' });
    expect((await register('new@corp.test', { invite: token(good.body.inviteUrl) })).res.status).toBe(201);
  });

  it('records attachment placeholders and changes passwords', async () => {
    const placeholders = [{ kind: 'image', name: 'screen.png' }];
    const made = await owner.call('post', `/projects/${projectId}/tasks`).send({ dueDate: DUE, title: 'with photo', placeholders });
    expect(made.body.task.placeholders).toEqual(placeholders);

    const change = (currentPassword: string) =>
      viewer.call('post', '/auth/password').send({ currentPassword, newPassword: 'another-password' });
    expect((await change('wrong-password')).status).toBe(400);
    expect((await change('test-password-1')).status).toBe(204);
    expect((await viewer.call('post', '/auth/login').send({ email: viewer.email, password: 'another-password' })).status).toBe(200);
  });
});

describe('files kept in the database', () => {
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200_000, 7)]);
  const voice = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(5000, 3)]);
  const put = (who: Client, kind: string, body: Buffer) =>
    who.call('post', `/workspaces/${workspaceId}/media?kind=${kind}`).set('content-type', 'application/octet-stream').send(body);

  it('stores pictures and voice, serves them to members only, and lets the assignee finish', async () => {
    const worker = await client('worker');
    await invite(worker, 'member');
    const first = await put(owner, 'image', png);
    const second = await put(owner, 'image', png);
    const clip = await put(owner, 'audio', voice);
    expect([first.status, second.status, clip.status]).toEqual([201, 201, 201]);

    const made = await owner.call('post', `/projects/${projectId}/tasks`).send({ dueDate: DUE,
      title: 'with files', assignees: [worker.id], priority: 'critical',
      images: [first.body.media, second.body.media], voiceNotes: [{ ...clip.body.media, duration: 3 }],
    });
    expect(made.status).toBe(201);
    expect(made.body.task.images).toHaveLength(2);
    expect(made.body.task.voiceNotes[0].duration).toBe(3);

    const url = made.body.task.images[0].url.replace('/api/v1', '');
    const file = await worker.call('get', url);
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toBe('image/png');
    expect(Buffer.compare(file.body, png)).toBe(0);
    expect((await worker.call('get', url).set('range', 'bytes=0-3')).status).toBe(206);
    expect((await outsider.call('get', url)).status).toBe(404);

    const proof = await put(worker, 'image', png);
    const done = await worker.call('patch', `/tasks/${made.body.task.id}/move`)
      .send({ status: 'done', proof: { images: [proof.body.media], note: 'Fixed it' } });
    expect(done.body.task.status).toBe('done');
    expect(done.body.task.completion).toMatchObject({ note: 'Fixed it', by: worker.id });
    expect(done.body.task.completion.images).toHaveLength(1);
    const reopened = await owner.call('patch', `/tasks/${made.body.task.id}/move`).send({ status: 'todo' });
    expect(reopened.body.task.completion).toBeNull();
  });

  it('rejects files that are not what they claim, are too large, or come from outsiders', async () => {
    expect((await put(owner, 'image', Buffer.from('<script>alert(1)</script>'))).status).toBe(400);
    expect((await put(owner, 'image', Buffer.concat([png, Buffer.alloc(5 * 1024 * 1024)]))).status).toBe(413);
    expect((await put(outsider, 'image', png)).status).toBe(404);
    expect((await put(viewer, 'image', png)).status).toBe(403);
  });
});

describe('operations', () => {
  it('protects the cleanup job and reports health', async () => {
    expect((await request(app).get('/api/v1/cron/purge')).status).toBe(401);
    const res = await request(app).get('/api/v1/cron/purge').set('authorization', `Bearer ${env.CRON_SECRET}`);
    expect(res.status).toBe(204);
    for (const path of ['/health', '/api/v1/health']) expect((await request(app).get(path)).body.status).toBe('ok');
  });
});
