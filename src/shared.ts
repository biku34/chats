import { z } from 'zod';

export const PRIORITIES = ['critical', 'high', 'medium', 'low'] as const;
export type Priority = (typeof PRIORITIES)[number];
export const PRIORITY_LABELS: Record<Priority, string> = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

export const ROLES = ['owner', 'admin', 'member', 'viewer'] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_RANK: Record<Role, number> = { viewer: 0, member: 1, admin: 2, owner: 3 };

export const DEFAULT_STATUSES = [
  { id: 'backlog', name: 'Backlog', order: 0 },
  { id: 'todo', name: 'To Do', order: 1 },
  { id: 'in_progress', name: 'In Progress', order: 2 },
  { id: 'in_review', name: 'In Review', order: 3 },
  { id: 'done', name: 'Done', order: 4 },
];

export const LIMITS = {
  title: 150,
  description: 10_000,
  message: 5_000,
  images: 10,
  /** Largest picture accepted from the device, before compression. */
  imageBytes: 25 * 1024 * 1024,
  /** Largest file kept in the database; below the serverless request limit. */
  storedBytes: 4 * 1024 * 1024,
  /** A 30-minute voice note is about 15 MB at the recorder's quality; the rest is headroom for uploaded files. */
  audioBytes: 60 * 1024 * 1024,
  voiceSeconds: 30 * 60,
  /** Voice notes one task can carry. */
  voiceNotes: 10,
  messagePage: 50,
};
export const IMAGE_FORMATS = ['jpg', 'jpeg', 'png', 'webp', 'gif'];
export const AUDIO_FORMATS = ['webm', 'mp4', 'm4a', 'mp3', 'ogg', 'wav', 'aac'];
export const IMAGE_MIME = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

export const objectId = z.string().regex(/^[a-f0-9]{24}$/i, 'Invalid id');

const email = z.string().trim().toLowerCase().email().max(200);
const name = z.string().trim().min(1, 'Required').max(80);

const newPassword = z.string().min(8, 'Use at least 8 characters').max(72);
export const registerSchema = z.object({
  name,
  email,
  password: newPassword,
  /** Invitation token, needed to join a company domain that already has accounts. */
  invite: z.string().max(200).optional(),
});
export const changePasswordSchema = z.object({ currentPassword: z.string().min(1).max(72), newPassword });
/** Signs in with a full email, or just the name before the @ when only one account has it. */
export const loginSchema = z.object({ email: z.string().trim().toLowerCase().min(1, 'Enter your email or username').max(200), password: z.string().min(1).max(72) });

export const createWorkspaceSchema = z.object({ name });
export const inviteSchema = z.object({ email, role: z.enum(['admin', 'member', 'viewer']) });
export const updateMemberSchema = z.object({ role: z.enum(ROLES) });

export const addMemberSchema = z.object({ userId: objectId, role: z.enum(['admin', 'member', 'viewer']) });
export const createTeammateSchema = z.object({ name, email, role: z.enum(['admin', 'member', 'viewer']) });

/** Shared mail providers are not companies, so their users never see each other. */
const PUBLIC_DOMAINS = new Set([
  'gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.co.in', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com',
  'icloud.com', 'me.com', 'aol.com', 'proton.me', 'protonmail.com', 'zoho.com', 'yandex.com', 'mail.com',
  'gmx.com', 'rediffmail.com',
]);
export const companyDomain = (address: string) => {
  const domain = address.split('@')[1]?.toLowerCase() ?? '';
  return domain && !PUBLIC_DOMAINS.has(domain) ? domain : null;
};

export const projectKey = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z][A-Z0-9]{1,9}$/, '2-10 letters or digits, starting with a letter');
export const createProjectSchema = z.object({ name, key: projectKey });
export const updateProjectSchema = z.object({
  name: name.optional(),
  key: projectKey.optional(),
  archived: z.boolean().optional(),
});

/** What the client sends after a direct upload. The API re-reads the asset from Cloudinary. */
export const mediaSchema = z.object({
  url: z.string().min(1).max(1000),
  publicId: z.string().min(1).max(300),
  duration: z.number().min(0).max(LIMITS.voiceSeconds + 2).optional(),
  format: z.string().max(10).optional(),
  bytes: z.number().int().nonnegative().optional(),
  width: z.number().int().nonnegative().optional(),
  height: z.number().int().nonnegative().optional(),
});
export type MediaInput = z.infer<typeof mediaSchema>;

/** An attachment noted on a ticket while media storage is not connected; no file is stored. */
export const placeholderSchema = z.object({
  kind: z.enum(['image', 'audio']),
  name: z.string().trim().min(1).max(120),
  duration: z.number().min(0).max(LIMITS.voiceSeconds + 2).optional(),
});
export type Placeholder = z.infer<typeof placeholderSchema>;

const taskFields = {
  title: z.string().trim().min(1, 'Title is required').max(LIMITS.title),
  description: z.string().max(LIMITS.description),
  priority: z.enum(PRIORITIES),
  status: z.string().max(40),
  assignees: z.array(objectId).max(20),
  labels: z.array(z.string().trim().min(1).max(30)).max(20),
  dueDate: z.string({ error: 'Choose a deadline' }).datetime({ error: 'Choose a deadline' }),
  images: z.array(mediaSchema).max(LIMITS.images),
  voiceNotes: z.array(mediaSchema).max(LIMITS.voiceNotes, `Up to ${LIMITS.voiceNotes} voice notes per task`),
  placeholders: z.array(placeholderSchema).max(LIMITS.images + 1),
};

export const createTaskSchema = z.object({
  title: taskFields.title,
  description: taskFields.description.default(''),
  priority: taskFields.priority.default('medium'),
  status: taskFields.status.default('todo'),
  assignees: taskFields.assignees.default([]),
  labels: taskFields.labels.default([]),
  dueDate: taskFields.dueDate,
  images: taskFields.images.default([]),
  voiceNotes: taskFields.voiceNotes.default([]),
  placeholders: taskFields.placeholders.default([]),
});
export type CreateTaskInput = z.input<typeof createTaskSchema>;
export type CreateTaskData = z.output<typeof createTaskSchema>;

export const updateTaskSchema = z
  .object({ ...taskFields, archived: z.boolean() })
  .partial()
  .strict();
export type UpdateTaskInput = z.infer<typeof updateTaskSchema>;

export const moveTaskSchema = z.object({
  status: z.string().max(40),
  /** Place the card directly before this task; null or omitted places it at the end. */
  beforeId: objectId.nullable().optional(),
  /** Optional photos and a note showing the finished work, kept when the task is marked done. */
  proof: z.object({
    images: z.array(mediaSchema).max(LIMITS.images).default([]),
    note: z.string().trim().max(LIMITS.description).default(''),
  }).optional(),
});

export const taskQuerySchema = z.object({
  status: z.string().max(40).optional(),
  /** open: anything not done. */
  state: z.enum(['open', 'done']).optional(),
  priority: z.enum(PRIORITIES).optional(),
  assignee: objectId.optional(),
  reporter: objectId.optional(),
  label: z.string().max(30).optional(),
  due: z.enum(['overdue', 'week', 'none']).optional(),
  q: z.string().max(100).optional(),
  sort: z.enum(['order', 'updated', 'created', 'due']).default('order'),
  cursor: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(500).default(50),
});

export const sendMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('text'),
    text: z.string().trim().min(1).max(LIMITS.message),
    mentions: z.array(objectId).max(20).default([]),
  }),
  z.object({ type: z.literal('image'), image: mediaSchema }),
  z.object({ type: z.literal('voice'), voice: mediaSchema }),
]);
export type SendMessageInput = z.input<typeof sendMessageSchema>;
export const editMessageSchema = z.object({ text: z.string().trim().min(1).max(LIMITS.message) });

export const signUploadSchema = z.object({ kind: z.enum(['image', 'audio']), workspaceId: objectId });
export const readNotificationsSchema = z.object({ ids: z.array(objectId).max(200).optional() });

// ---------- Response shapes ----------
export interface UserDto { id: string; name: string; email: string }
export interface WorkspaceDto { id: string; name: string; slug: string; role: Role }
export interface DirectoryDto {
  domain: string | null; people: { userId: string; name: string; email: string; member: boolean }[];
}
export interface MemberDto { userId: string; name: string; email: string; role: Role }
export interface StatusDto { id: string; name: string; order: number }
export interface ProjectDto {
  id: string; workspaceId: string; name: string; key: string; statuses: StatusDto[]; archived: boolean;
}
export interface MediaDto {
  url: string; publicId: string; duration?: number; format?: string; bytes?: number; width?: number; height?: number;
}
export interface TaskDto {
  id: string; projectId: string; workspaceId: string; key: string; title: string; description: string;
  priority: Priority; status: string; order: number; assignees: string[]; labels: string[];
  dueDate: string | null; reporterId: string; images: MediaDto[]; voiceNotes: MediaDto[];
  placeholders: Placeholder[]; commentCount: number; archived: boolean; createdAt: string; updatedAt: string;
  /** When it was last marked done. */
  doneAt: string | null;
  /** What the person who finished it attached when marking it done. */
  completion: { images: MediaDto[]; note: string; by: string; at: string } | null;
}
/** Finished tasks arrive on the dashboard this many at a time. */
export const DONE_PAGE = 20;
export interface DashboardDto {
  project: ProjectDto | null; role: Role; members: MemberDto[];
  open: TaskDto[]; done: TaskDto[]; doneTotal: number;
}
export interface MessageDto {
  id: string; taskId: string; sender: { id: string; name: string }; type: 'text' | 'image' | 'voice' | 'system';
  text: string; image: MediaDto | null; voice: MediaDto | null; mentions: string[];
  editedAt: string | null; deletedAt: string | null; createdAt: string;
}
export interface NotificationDto {
  id: string; type: 'assigned' | 'mentioned' | 'status' | 'message'; taskId: string; taskKey: string;
  taskTitle: string; actorName: string; readAt: string | null; createdAt: string;
}
export interface ActivityDto {
  id: string; actorName: string; action: string; from: string | null; to: string | null; createdAt: string;
}
export interface StatsDto {
  total: number; byStatus: Record<string, number>; byPriority: Record<Priority, number>;
  overdue: TaskDto[]; recent: (ActivityDto & { taskId: string; taskKey: string })[];
}
export interface ApiError { error: { code: string; message: string; details?: { path: string; message: string }[] } }
