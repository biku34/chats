'use client';
import { useEffect, useState } from 'react';
import Markdown from 'react-markdown';
import { LIMITS, type MemberDto, type ProjectDto, type TaskDto, type UpdateTaskInput } from '@/shared';
import { errorText } from '@/lib/api';
import { fromDateInput, parseLabels, toDateInput, when } from '@/lib/format';
import { upload } from '@/lib/uploads';
import { AudioPlayer, VoiceRecorder, type Recording } from './audio';
import { PrioritySelect } from './create-task';
import { ImageGrid, ImagePicker } from './images';
import { useToast } from './providers';
import { MemberPicker } from './ui';

export function TaskDetails({ task, project, members, canEdit, canMove, save }: {
  task: TaskDto; project: ProjectDto; members: MemberDto[]; canEdit: boolean; canMove: boolean;
  save: (patch: UpdateTaskInput) => Promise<boolean>;
}) {
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description);
  const [labels, setLabels] = useState(task.labels.join(', '));
  const [files, setFiles] = useState<File[]>([]);
  const [voice, setVoice] = useState<Recording | null>(null);
  const [uploading, setUploading] = useState(false);
  useEffect(() => setLabels(task.labels.join(', ')), [task.labels.join(',')]);
  const reporter = members.find((m) => m.userId === task.reporterId)?.name ?? 'Former user';

  async function attach() {
    setUploading(true);
    try {
      const images = await Promise.all(files.map((f) => upload(task.workspaceId, 'image', f)));
      const voiceNote = voice ? await upload(task.workspaceId, 'audio', voice.blob, voice.duration) : undefined;
      const ok = await save({
        ...(images.length ? { images: [...task.images, ...images] } : {}),
        ...(voiceNote ? { voiceNote } : {}),
      });
      if (ok) { setFiles([]); setVoice(null); }
    } catch (err) { toast(errorText(err)); }
    setUploading(false);
  }

  return (
    <div className="space-y-4">
      <div>
        <p className="font-mono text-xs text-muted">{task.key}</p>
        {editing ? (
          <form className="space-y-2" onSubmit={async (e) => { e.preventDefault(); if (await save({ title, description })) setEditing(false); }}>
            <input autoFocus className="field text-lg font-semibold" aria-label="Title" required maxLength={LIMITS.title} value={title} onChange={(e) => setTitle(e.target.value)} />
            <textarea className="field min-h-40" aria-label="Description" maxLength={LIMITS.description} value={description} onChange={(e) => setDescription(e.target.value)} />
            <div className="flex gap-2">
              <button className="btn btn-primary">Save</button>
              <button type="button" className="btn" onClick={() => setEditing(false)}>Cancel</button>
            </div>
          </form>
        ) : (
          <>
            <div className="flex items-start gap-2">
              <h1 className="flex-1 break-words text-xl font-semibold">{task.title}</h1>
              {canEdit && <button className="btn" onClick={() => { setTitle(task.title); setDescription(task.description); setEditing(true); }}>Edit</button>}
            </div>
            <div className="markdown break-words text-sm">
              {task.description ? <Markdown>{task.description}</Markdown> : <p className="text-muted">No description.</p>}
            </div>
          </>
        )}
        <p className="mt-1 text-xs text-muted">Created by {reporter} · {when(task.createdAt)}</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label><span className="label">Status</span>
          <select className="field" disabled={!canMove} value={task.status} onChange={(e) => void save({ status: e.target.value })}>
            {project.statuses.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label><span className="label">Due date</span>
          <input type="date" className="field" disabled={!canEdit} value={toDateInput(task.dueDate)} onChange={(e) => void save({ dueDate: fromDateInput(e.target.value) })} />
        </label>
      </div>
      <div><span className="label">Priority</span><PrioritySelect disabled={!canEdit} value={task.priority} onChange={(priority) => void save({ priority })} /></div>
      <div><span className="label">Assignees</span>
        <MemberPicker disabled={!canEdit} members={members.filter((m) => m.role !== 'viewer')} value={task.assignees} onChange={(assignees) => void save({ assignees })} />
      </div>
      <label className="block"><span className="label">Labels</span>
        <input className="field" disabled={!canEdit} placeholder="bug, mobile" value={labels} onChange={(e) => setLabels(e.target.value)}
          onBlur={() => void save({ labels: parseLabels(labels) })} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
      </label>

      <div className="space-y-2">
        <span className="label">Attachments</span>
        {task.voiceNote && (
          <div className="flex flex-wrap items-center gap-2">
            <AudioPlayer src={task.voiceNote.url} duration={task.voiceNote.duration} />
            {canEdit && <button className="btn btn-danger" onClick={() => confirm('Remove the voice note?') && void save({ voiceNote: null })}>Remove</button>}
          </div>
        )}
        <ImageGrid images={task.images} onRemove={canEdit ? (id) => confirm('Remove this image?') && void save({ images: task.images.filter((i) => i.publicId !== id) }) : undefined} />
        {!task.voiceNote && !task.images.length && <p className="text-sm text-muted">None.</p>}
        {canEdit && (
          <details>
            <summary className="cursor-pointer text-sm text-accent">Add attachments</summary>
            <div className="mt-2 space-y-2">
              <VoiceRecorder value={voice} onChange={setVoice} />
              <ImagePicker files={files} onChange={(next) => setFiles(next.slice(0, LIMITS.images - task.images.length))} />
              <button className="btn btn-primary" disabled={uploading || (!files.length && !voice)} onClick={() => void attach()}>
                {uploading ? 'Uploading…' : 'Upload'}
              </button>
            </div>
          </details>
        )}
      </div>
    </div>
  );
}
