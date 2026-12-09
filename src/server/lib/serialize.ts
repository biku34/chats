import type { MediaDto, MessageDto, ProjectDto, TaskDto, UserDto } from '@/shared';
import { User, type MessageDoc, type ProjectDoc, type TaskDoc } from '../models';

const iso = (d?: Date | null) => (d ? d.toISOString() : null);

export function toMedia(m: any): MediaDto | null {
  if (!m?.publicId) return null;
  const { url, publicId, duration, format, bytes, width, height } = m;
  return { url, publicId, duration, format, bytes, width, height };
}

/** A task's voice notes in order, with the single note that older tasks were saved with coming first. */
export function voiceNotesOf(t: { voiceNote?: any; voiceNotes?: any[] | null }): any[] {
  return [...(t.voiceNote?.publicId ? [t.voiceNote] : []), ...(t.voiceNotes ?? [])];
}

export const toUser = (u: { _id: unknown; name: string; email: string }): UserDto => ({
  id: String(u._id),
  name: u.name,
  email: u.email,
});

export const toProject = (p: ProjectDoc): ProjectDto => ({
  id: p.id,
  workspaceId: String(p.workspaceId),
  name: p.name,
  key: p.key,
  statuses: [...p.statuses]
    .map((s) => ({ id: s.id!, name: s.name!, order: s.order! }))
    .sort((a, b) => a.order - b.order),
  archived: p.archived,
});

export const toTask = (t: TaskDoc): TaskDto => ({
  id: t.id,
  projectId: String(t.projectId),
  workspaceId: String(t.workspaceId),
  key: t.key,
  title: t.title,
  description: t.description,
  priority: t.priority,
  status: t.status,
  order: t.order,
  assignees: t.assignees.map(String),
  labels: [...t.labels],
  dueDate: iso(t.dueDate),
  reporterId: String(t.reporterId),
  images: t.images.map((i) => toMedia(i)!),
  voiceNotes: voiceNotesOf(t).map((v) => toMedia(v)!),
  placeholders: (t.placeholders ?? []).map((p) => ({
    kind: p.kind,
    name: p.name,
    ...(p.duration != null ? { duration: p.duration } : {}),
  })),
  commentCount: t.commentCount,
  doneAt: iso(t.doneAt),
  completion: t.completion
    ? {
        images: t.completion.images.map((i) => toMedia(i)!),
        note: t.completion.note ?? '',
        by: String(t.completion.by),
        at: iso(t.completion.at)!,
      }
    : null,
  archived: t.archived,
  createdAt: iso((t as any).createdAt)!,
  updatedAt: iso((t as any).updatedAt)!,
});

export async function userNames(ids: unknown[]): Promise<Map<string, string>> {
  const users = await User.find({ _id: { $in: [...new Set(ids.map(String))] } }, { name: 1 }).lean();
  return new Map(users.map((u) => [String(u._id), u.name]));
}

export async function toMessages(docs: MessageDoc[]): Promise<MessageDto[]> {
  const names = await userNames(docs.map((d) => d.senderId));
  return docs.map((m) => {
    const gone = Boolean(m.deletedAt);
    return {
      id: m.id,
      taskId: String(m.taskId),
      sender: { id: String(m.senderId), name: names.get(String(m.senderId)) ?? 'Former user' },
      type: m.type,
      text: gone ? '' : m.text,
      image: gone ? null : toMedia(m.image),
      voice: gone ? null : toMedia(m.voice),
      mentions: gone ? [] : m.mentions.map(String),
      editedAt: iso(m.editedAt),
      deletedAt: iso(m.deletedAt),
      createdAt: iso((m as any).createdAt)!,
    };
  });
}
