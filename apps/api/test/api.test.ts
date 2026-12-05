import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import mongoose from 'mongoose';
import { io as connect, type Socket } from 'socket.io-client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { env } from '../src/config/env';
import { setAssetFetcher } from '../src/modules/uploads/cloudinary';
import { attachSockets } from '../src/sockets';

const app = createApp();
let server: Server;
let url: string;
let ioServer: ReturnType<typeof attachSockets>;
const sockets: Socket[] = [];

async function client(name: string) {
  const agent = request.agent(app);
  const csrf: string = (await agent.get('/api/v1/auth/csrf')).body.csrfToken;
  const call = (method: 'get' | 'post' | 'patch' | 'delete', path: string) =>
    agent[method](`/api/v1${path}`).set('x-csrf-token', csrf);
  const email = `${name}@example.test`;
  const res = await call('post', '/auth/register').send({ name, email, password: 'test-password-1' });
  expect(res.status).toBe(201);
  return { agent, call, email, id: res.body.user.id as string };
}
type Client = Awaited<ReturnType<typeof client>>;

async function socketFor(c: Client) {
  const { token } = (await c.call('get', '/auth/socket-token')).body;
  const socket = connect(url, { auth: { token }, transports: ['websocket'] });
  sockets.push(socket);
  await new Promise<void>((resolve, reject) => {
    socket.once('connect', () => resolve());
    socket.once('connect_error', reject);
  });
  return socket;
}

const next = <T = any>(socket: Socket, event: string) => new Promise<T>((resolve) => socket.once(event, resolve));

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
    format: kind === 'image' ? 'png' : 'webm',
  }));
  server = createServer(app);
  ioServer = attachSockets(server);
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
  sockets.forEach((s) => s.disconnect());
  await new Promise<void>((r) => ioServer.close(() => r()));
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

describe('auth', () => {
  it('rejects state changes without a CSRF token', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({ email: owner.email, password: 'test-password-1' });
    expect(res.status).toBe(403);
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
      ['one', 'two', 'three'].map((title) => owner.call('post', `/projects/${projectId}/tasks`).send({ title })),
    );
    expect(results.map((r) => r.body.task.key).sort()).toEqual(['CHT-1', 'CHT-2', 'CHT-3']);
    expect(results[0]!.body.task).toMatchObject({ priority: 'medium', status: 'todo' });
  });

  it('pushes new tasks with attachments to other viewers of the project', async () => {
    const socket = await socketFor(viewer);
    expect(await socket.emitWithAck('project:join', { projectId })).toEqual({ ok: true });
    const created = next(socket, 'task:created');
    const res = await member.call('post', `/projects/${projectId}/tasks`).send({
      title: 'Login button misaligned',
      priority: 'high',
      images: [{ url: 'https://example.test/a', publicId: `chats/${workspaceId}/images/a` }],
      voiceNote: { url: 'https://example.test/v', publicId: `chats/${workspaceId}/audio/v`, duration: 42 },
    });
    expect(res.status).toBe(201);
    taskId = res.body.task.id;
    expect(res.body.task.voiceNote.duration).toBe(42);
    expect((await created).id).toBe(taskId);
  });

  it('rejects attachments from another folder or over the size limit', async () => {
    for (const publicId of ['chats/000000000000000000000000/images/a', `chats/${workspaceId}/images/huge`]) {
      const res = await owner
        .call('post', `/projects/${projectId}/tasks`)
        .send({ title: 'bad', images: [{ url: 'https://example.test/a', publicId }] });
      expect(res.status).toBe(400);
    }
  });

  it('keeps viewers read-only and hides the workspace from outsiders', async () => {
    expect((await viewer.call('post', `/projects/${projectId}/tasks`).send({ title: 'no' })).status).toBe(403);
    expect((await viewer.call('post', `/tasks/${taskId}/messages`).send({ type: 'text', text: 'no' })).status).toBe(403);
    expect((await viewer.call('get', `/tasks/${taskId}`)).status).toBe(200);
    for (const path of [`/tasks/${taskId}`, `/projects/${projectId}/tasks`, `/tasks/${taskId}/messages`, `/workspaces/${workspaceId}/members`]) {
      expect((await outsider.call('get', path)).status).toBe(404);
    }
    expect((await outsider.call('post', '/uploads/sign').send({ kind: 'image', workspaceId })).status).toBe(404);
    const socket = await socketFor(outsider);
    expect(await socket.emitWithAck('task:join', { taskId })).toEqual({ ok: false });
  });

  it('lets members edit only their own tasks, but move tasks assigned to them', async () => {
    const other = (await owner.call('post', `/projects/${projectId}/tasks`).send({ title: 'owners task' })).body.task;
    expect((await member.call('patch', `/tasks/${other.id}`).send({ title: 'hijack' })).status).toBe(403);
    expect((await member.call('patch', `/tasks/${other.id}/move`).send({ status: 'done' })).status).toBe(403);
    await owner.call('patch', `/tasks/${other.id}`).send({ assignees: [member.id] });
    expect((await member.call('patch', `/tasks/${other.id}/move`).send({ status: 'done' })).status).toBe(200);
    const notes = (await member.call('get', '/notifications')).body.notifications;
    expect(notes.some((n: any) => n.type === 'assigned' && n.taskId === other.id)).toBe(true);
  });

  it('orders cards within a column and logs status moves', async () => {
    const make = async (title: string) =>
      (await owner.call('post', `/projects/${projectId}/tasks`).send({ title, status: 'backlog' })).body.task;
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

describe('thread', () => {
  it('delivers messages live and notifies mentioned members only', async () => {
    const socket = await socketFor(owner);
    await socket.emitWithAck('task:join', { taskId });
    const incoming = next(socket, 'message:new');
    const mention = next(socket, 'notification:new');
    const res = await member
      .call('post', `/tasks/${taskId}/messages`)
      .send({ type: 'text', text: 'ping @owner', mentions: [owner.id, outsider.id] });
    expect(res.status).toBe(201);
    expect(res.body.message.mentions).toEqual([owner.id]);
    expect((await incoming).text).toBe('ping @owner');
    expect((await mention).type).toBe('mentioned');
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
    const socket = await socketFor(member);
    await socket.emitWithAck('task:join', { taskId });
    const reset = next(socket, 'rooms:reset');
    const leaked: unknown[] = [];
    expect((await owner.call('delete', `/workspaces/${workspaceId}/members/${member.id}`)).status).toBe(204);
    await reset;
    socket.on('message:new', (m) => leaked.push(m));
    await owner.call('post', `/tasks/${taskId}/messages`).send({ type: 'text', text: 'private' });
    await new Promise((r) => setTimeout(r, 200));
    expect(leaked).toEqual([]);
    expect((await member.call('get', `/tasks/${taskId}`)).status).toBe(404);
    expect((await member.call('get', '/notifications')).body.notifications).toHaveLength(0);
  });
});
