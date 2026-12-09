import mongoose, { Schema, type HydratedDocument, type InferSchemaType, type Model } from 'mongoose';
import { PRIORITIES, ROLES } from '@/shared';

const model = <S extends Schema>(name: string, schema: S): Model<InferSchemaType<S>> =>
  (mongoose.models[name] as Model<InferSchemaType<S>>) ?? mongoose.model(name, schema);

const ref = (name: string) => ({ type: Schema.Types.ObjectId, ref: name, required: true as const });

const media = new Schema(
  {
    url: { type: String, required: true },
    publicId: { type: String, required: true },
    duration: Number,
    format: String,
    bytes: Number,
    width: Number,
    height: Number,
  },
  { _id: false },
);

const placeholder = new Schema(
  { kind: { type: String, enum: ['image', 'audio'], required: true }, name: { type: String, required: true }, duration: Number },
  { _id: false },
);

const userSchema = new Schema(
  {
    name: { type: String, required: true },
    email: { type: String, required: true, unique: true },
    passwordHash: { type: String, required: true },
    avatar: { url: String, publicId: String },
    emailVerified: { type: Boolean, default: false },
  },
  { timestamps: true },
);

const sessionSchema = new Schema(
  {
    userId: ref('User'),
    family: { type: String, required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const workspaceSchema = new Schema(
  {
    name: { type: String, required: true },
    slug: { type: String, required: true, unique: true },
    ownerId: ref('User'),
    members: [
      {
        _id: false,
        userId: ref('User'),
        role: { type: String, enum: ROLES, required: true },
        joinedAt: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true },
);
workspaceSchema.index({ 'members.userId': 1 });

const inviteSchema = new Schema(
  {
    workspaceId: ref('Workspace'),
    email: { type: String, required: true },
    role: { type: String, enum: ['admin', 'member', 'viewer'], required: true },
    tokenHash: { type: String, required: true, unique: true },
    invitedBy: ref('User'),
    expiresAt: { type: Date, required: true },
    acceptedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
inviteSchema.index({ workspaceId: 1, email: 1 });

const auditSchema = new Schema(
  { workspaceId: ref('Workspace'), actorId: ref('User'), action: String, targetId: String, from: String, to: String },
  { timestamps: true },
);

const projectSchema = new Schema(
  {
    workspaceId: ref('Workspace'),
    name: { type: String, required: true },
    key: { type: String, required: true },
    taskCounter: { type: Number, default: 0 },
    statuses: [{ _id: false, id: String, name: String, order: Number }],
    archived: { type: Boolean, default: false },
  },
  { timestamps: true },
);
projectSchema.index({ workspaceId: 1, key: 1 }, { unique: true });

const taskSchema = new Schema(
  {
    projectId: ref('Project'),
    workspaceId: ref('Workspace'),
    key: { type: String, required: true },
    title: { type: String, required: true },
    description: { type: String, default: '' },
    priority: { type: String, enum: PRIORITIES, default: 'medium', required: true },
    status: { type: String, required: true },
    order: { type: Number, required: true },
    assignees: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    labels: [String],
    dueDate: { type: Date, default: null },
    reporterId: ref('User'),
    images: [media],
    /** The single note older tasks were saved with; read as the first of voiceNotes. */
    voiceNote: { type: media, default: null },
    voiceNotes: [media],
    placeholders: [placeholder],
    doneAt: { type: Date, default: null },
    completion: {
      type: new Schema(
        { images: [media], note: { type: String, default: '' }, by: { type: Schema.Types.ObjectId, ref: 'User' }, at: Date },
        { _id: false },
      ),
      default: null,
    },
    commentCount: { type: Number, default: 0 },
    archived: { type: Boolean, default: false },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
taskSchema.index({ projectId: 1, status: 1, order: 1 });
taskSchema.index({ projectId: 1, priority: 1 });
// The dashboard: open work by priority, and the latest finished work, optionally for one assignee.
taskSchema.index({ projectId: 1, deletedAt: 1, status: 1, updatedAt: -1 });
taskSchema.index({ projectId: 1, assignees: 1, deletedAt: 1, status: 1, updatedAt: -1 });
taskSchema.index({ assignees: 1 });
taskSchema.index({ title: 'text', description: 'text' });
// Keys can be renamed, so uniqueness is per project.
taskSchema.index({ projectId: 1, key: 1 }, { unique: true });

const messageSchema = new Schema(
  {
    taskId: ref('Task'),
    senderId: ref('User'),
    type: { type: String, enum: ['text', 'image', 'voice', 'system'], required: true },
    text: { type: String, default: '' },
    image: { type: media, default: null },
    voice: { type: media, default: null },
    mentions: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    editedAt: { type: Date, default: null },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
messageSchema.index({ taskId: 1, createdAt: -1 });
messageSchema.index({ taskId: 1, _id: -1 });

const notificationSchema = new Schema(
  {
    userId: ref('User'),
    type: { type: String, enum: ['assigned', 'mentioned', 'status', 'message'], required: true },
    taskId: ref('Task'),
    messageId: { type: Schema.Types.ObjectId, ref: 'Message', default: null },
    actorId: ref('User'),
    readAt: { type: Date, default: null },
  },
  { timestamps: true },
);
notificationSchema.index({ userId: 1, readAt: 1, createdAt: -1 });

const activitySchema = new Schema(
  {
    taskId: ref('Task'),
    projectId: ref('Project'),
    actorId: ref('User'),
    action: { type: String, required: true },
    from: { type: String, default: null },
    to: { type: String, default: null },
  },
  { timestamps: true },
);
activitySchema.index({ taskId: 1, createdAt: -1 });
activitySchema.index({ projectId: 1, createdAt: -1 });

/** Live-update feed read by open event streams; entries expire after a few minutes. */
const eventSchema = new Schema({
  room: { type: String, required: true },
  event: { type: String, required: true },
  payload: { type: Schema.Types.Mixed },
  createdAt: { type: Date, default: Date.now },
});
eventSchema.index({ createdAt: 1 }, { expireAfterSeconds: 300 });
eventSchema.index({ room: 1, createdAt: 1 });

/** Rate-limit counters, shared by every function instance. */

/** File contents, when they are kept in the database rather than Cloudinary. */
const fileSchema = new Schema(
  {
    workspaceId: ref('Workspace'),
    uploaderId: ref('User'),
    kind: { type: String, enum: ['image', 'audio'], required: true },
    mime: { type: String, required: true },
    format: { type: String, required: true },
    bytes: { type: Number, required: true },
    data: { type: Buffer, required: true },
    attached: { type: Boolean, default: false },
  },
  { timestamps: true },
);
fileSchema.index({ workspaceId: 1 });
fileSchema.index({ attached: 1, createdAt: 1 });
export const Media = model('Media', fileSchema);

export const LiveEvent = model('LiveEvent', eventSchema);
export const User = model('User', userSchema);
export const Session = model('Session', sessionSchema);
export const Workspace = model('Workspace', workspaceSchema);
export const Invite = model('Invite', inviteSchema);
export const Audit = model('Audit', auditSchema);
export const Project = model('Project', projectSchema);
export const Task = model('Task', taskSchema);
export const Message = model('Message', messageSchema);
export const Notification = model('Notification', notificationSchema);
export const Activity = model('Activity', activitySchema);

export type WorkspaceDoc = HydratedDocument<InferSchemaType<typeof workspaceSchema>>;
export type ProjectDoc = HydratedDocument<InferSchemaType<typeof projectSchema>>;
export type TaskDoc = HydratedDocument<InferSchemaType<typeof taskSchema>>;
export type MessageDoc = HydratedDocument<InferSchemaType<typeof messageSchema>>;
