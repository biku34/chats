import type { Types } from 'mongoose';
import { PRIORITY_LABELS, type CreateTaskData, type MediaInput, type Priority, type UpdateTaskInput } from '@/shared';
import { badRequest, forbidden, notFound } from '../../lib/errors';
import { toMedia, toTask, voiceNotesOf } from '../../lib/serialize';
import { Project, Task, type ProjectDoc, type TaskDoc, type WorkspaceDoc } from '../../models';
import { emit, rooms } from '../../realtime/events';
import { record } from '../messages/service';
import { notify } from '../notifications/service';
import { destroyAsset, verifyAsset, type Kind } from '../uploads/cloudinary';

const ORDER_STEP = 1024;

const statusName = (project: ProjectDoc, id: string) => {
  const status = project.statuses.find((s) => s.id === id);
  if (!status) throw badRequest('Unknown status');
  return status.name!;
};

function assertMembers(workspace: WorkspaceDoc, ids: string[]) {
  const members = new Set(workspace.members.map((m) => String(m.userId)));
  if (ids.some((id) => !members.has(id))) throw badRequest('Assignees must belong to the workspace');
}

const live = (projectId: Types.ObjectId, status: string) => ({ projectId, status, deletedAt: null });

async function endOfColumn(projectId: Types.ObjectId, status: string) {
  const last = await Task.findOne(live(projectId, status), { order: 1 }).sort({ order: -1 });
  return (last?.order ?? 0) + ORDER_STEP;
}

/** Already-attached images are kept as stored; only new ones are looked up. */
const verifyImages = (images: MediaInput[], workspaceId: string, existing: TaskDoc | null = null) =>
  Promise.all(
    images.map(async (img) => {
      const kept = existing?.images.find((e) => e.publicId === img.publicId);
      return kept ? toMedia(kept)! : verifyAsset(img, workspaceId, 'image');
    }),
  );

/** Already-attached voice notes are kept as stored; only new ones are looked up. */
const verifyVoiceNotes = (notes: MediaInput[], workspaceId: string, existing: TaskDoc | null = null) => {
  const current = existing ? voiceNotesOf(existing) : [];
  return Promise.all(
    notes.map(async (note) => {
      const kept = current.find((e) => e.publicId === note.publicId);
      return kept ? toMedia(kept)! : verifyAsset(note, workspaceId, 'audio');
    }),
  );
};

export async function createTask(project: ProjectDoc, workspace: WorkspaceDoc, actorId: string, input: CreateTaskData) {
  if (project.archived) throw badRequest('This project is archived');
  statusName(project, input.status);
  assertMembers(workspace, input.assignees);
  const images = await verifyImages(input.images, workspace.id);
  const voiceNotes = await verifyVoiceNotes(input.voiceNotes, workspace.id);

  const counted = await Project.findByIdAndUpdate(project._id, { $inc: { taskCounter: 1 } }, { new: true });
  if (!counted) throw notFound('Project');
  const task = (await Task.create({
    ...input,
    assignees: [...new Set(input.assignees)],
    images,
    voiceNotes,
    key: `${counted.key}-${counted.taskCounter}`,
    projectId: project._id,
    workspaceId: workspace._id,
    reporterId: actorId,
    order: await endOfColumn(project._id, input.status),
  })) as unknown as TaskDoc;

  await record(task, actorId, { action: 'created' });
  await emit(rooms.project(project._id), 'task:created', toTask(task));
  await notify(task.assignees, { type: 'assigned', taskId: task._id, actorId });
  return task;
}

export async function updateTask(
  project: ProjectDoc,
  workspace: WorkspaceDoc,
  task: TaskDoc,
  actorId: string,
  input: UpdateTaskInput,
) {
  const events: { action: string; from?: string | null; to?: string | null; text?: string }[] = [];
  const previousAssignees = task.assignees.map(String);
  const orphaned: { publicId: string; kind: Kind }[] = [];
  let statusChanged = false;

  if (input.title !== undefined && input.title !== task.title) {
    events.push({ action: 'title', from: task.title, to: input.title });
    task.title = input.title;
  }
  if (input.description !== undefined && input.description !== task.description) {
    events.push({ action: 'description' });
    task.description = input.description;
  }
  if (input.priority !== undefined && input.priority !== task.priority) {
    const from = PRIORITY_LABELS[task.priority as Priority];
    const to = PRIORITY_LABELS[input.priority];
    events.push({ action: 'priority', from, to, text: `Priority changed ${from} → ${to}` });
    task.priority = input.priority;
  }
  if (input.status !== undefined && input.status !== task.status) {
    const to = statusName(project, input.status);
    events.push({ action: 'status', from: statusName(project, task.status), to, text: `Status moved to ${to}` });
    if (input.status === 'done' && !task.assignees.some((a) => String(a) === actorId)) {
      throw forbidden('Only the person this task is assigned to can mark it done');
    }
    task.order = await endOfColumn(project._id, input.status);
    task.doneAt = input.status === 'done' ? new Date() : null;
    if (input.status !== 'done' && task.completion) task.set('completion', null);
    task.status = input.status;
    statusChanged = true;
  }
  if (input.assignees !== undefined) {
    assertMembers(workspace, input.assignees);
    const next = [...new Set(input.assignees)];
    if ([...next].sort().join() !== [...previousAssignees].sort().join()) {
      events.push({ action: 'assignees', text: 'Assignees changed' });
      task.set('assignees', next);
    }
  }
  if (input.labels !== undefined && input.labels.join() !== task.labels.join()) {
    events.push({ action: 'labels', from: task.labels.join(', '), to: input.labels.join(', ') });
    task.set('labels', input.labels);
  }
  if (input.dueDate !== undefined) {
    const from = task.dueDate?.toISOString() ?? null;
    if (from !== input.dueDate) {
      events.push({ action: 'dueDate', from, to: input.dueDate, text: input.dueDate ? 'Due date changed' : 'Due date removed' });
      task.dueDate = input.dueDate ? new Date(input.dueDate) : null;
    }
  }
  if (input.images !== undefined) {
    const images = await verifyImages(input.images, workspace.id, task);
    const keep = new Set(images.map((i) => i.publicId));
    const removed = task.images.filter((i) => !keep.has(i.publicId));
    if (removed.length || images.length !== task.images.length) {
      removed.forEach((i) => orphaned.push({ publicId: i.publicId, kind: 'image' }));
      events.push({ action: 'images', text: 'Images updated' });
      task.set('images', images);
    }
  }
  if (input.voiceNotes !== undefined) {
    const before = voiceNotesOf(task);
    const notes = await verifyVoiceNotes(input.voiceNotes, workspace.id, task);
    const keep = new Set(notes.map((n) => n.publicId));
    const removed = before.filter((n) => !keep.has(n.publicId));
    if (removed.length || notes.length !== before.length) {
      removed.forEach((n) => orphaned.push({ publicId: n.publicId, kind: 'audio' }));
      events.push({
        action: 'voiceNote',
        text: notes.length > before.length ? 'Voice note added' : notes.length < before.length ? 'Voice note removed' : 'Voice notes updated',
      });
      task.set('voiceNote', null);
      task.set('voiceNotes', notes);
    }
  }
  if (input.placeholders !== undefined && JSON.stringify(input.placeholders) !== JSON.stringify(toTask(task).placeholders)) {
    events.push({ action: 'attachments' });
    task.set('placeholders', input.placeholders);
  }
  if (input.archived !== undefined && input.archived !== task.archived) {
    events.push({ action: input.archived ? 'archived' : 'restored', text: input.archived ? 'Task archived' : 'Task restored' });
    task.archived = input.archived;
  }

  if (!events.length) return task;
  await task.save();
  await Promise.all(orphaned.map((o) => destroyAsset(o.publicId, o.kind)));
  for (const { text, ...entry } of events) await record(task, actorId, entry, text);
  await emit(rooms.project(task.projectId), 'task:updated', toTask(task));
  await emit(rooms.task(task._id), 'task:updated', toTask(task));

  const added = task.assignees.map(String).filter((id) => !previousAssignees.includes(id));
  await notify(added, { type: 'assigned', taskId: task._id, actorId });
  if (statusChanged) await notify([task.reporterId, ...task.assignees], { type: 'status', taskId: task._id, actorId });
  return task;
}

async function dropProof(task: TaskDoc) {
  for (const img of task.completion?.images ?? []) await destroyAsset(img.publicId!, 'image');
}

export async function moveTask(
  project: ProjectDoc,
  task: TaskDoc,
  actorId: string,
  status: string,
  beforeId: string | null,
  proof?: { images: MediaInput[]; note: string },
) {
  const to = statusName(project, status);
  const from = statusName(project, task.status);
  const column = await Task.find({ ...live(project._id, status), _id: { $ne: task._id } }).sort({ order: 1, _id: 1 });
  const found = beforeId ? column.findIndex((t) => t.id === beforeId) : -1;
  const index = found === -1 ? column.length : found;
  const prev = column[index - 1]?.order;
  const next = column[index]?.order;
  let order =
    next === undefined ? (prev ?? 0) + ORDER_STEP : prev === undefined ? next - ORDER_STEP : (prev + next) / 2;

  // Re-space the column once repeated insertions exhaust the gap between two cards.
  if (prev !== undefined && next !== undefined && next - prev < 1e-6) {
    const ids = column.map((t) => t._id);
    ids.splice(index, 0, task._id);
    await Task.bulkWrite(
      ids.map((_id, i) => ({ updateOne: { filter: { _id }, update: { order: (i + 1) * ORDER_STEP } } })),
    );
    order = (index + 1) * ORDER_STEP;
    for (const t of await Task.find({ _id: { $in: column.map((c) => c._id) } })) {
      await emit(rooms.project(project._id), 'task:moved', toTask(t as unknown as TaskDoc));
    }
  }

  const changed = task.status !== status;
  if (status === 'done' && proof && (proof.images.length || proof.note)) {
    const images = await Promise.all(proof.images.map((img) => verifyAsset(img, String(task.workspaceId), 'image')));
    await dropProof(task);
    task.set('completion', { images, note: proof.note, by: actorId, at: new Date() });
  } else if (status !== 'done' && task.completion) {
    // Reopened: the old proof no longer describes the work.
    await dropProof(task);
    task.set('completion', null);
  }
  if (changed) task.doneAt = status === 'done' ? new Date() : null;
  task.status = status;
  task.order = order;
  await task.save();
  if (changed) {
    await record(task, actorId, { action: 'status', from, to }, `Status moved to ${to}`);
    await notify([task.reporterId, ...task.assignees], { type: 'status', taskId: task._id, actorId });
  }
  await emit(rooms.project(project._id), 'task:moved', toTask(task));
  await emit(rooms.task(task._id), 'task:updated', toTask(task));
  return task;
}
