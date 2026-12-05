'use client';
import { useEffect, useState } from 'react';
import Markdown from 'react-markdown';
import { LIMITS, type MemberDto, type ProjectDto, type TaskDto, type UpdateTaskInput } from '@/shared';
import { errorText } from '@/lib/api';
import { parseLabels, when } from '@/lib/format';
import { useUploadsReady } from '@/lib/queries';
import { upload } from '@/lib/uploads';
import { AudioPlayer, VoiceRecorder, type Recording } from './audio';
import { DeadlinePicker } from './date-picker';
import { Icon } from './icons';
import { ImageGrid, ImagePicker, Placeholders } from './images';
import { useToast } from './providers';
import { MemberPicker, SeveritySelect, StatusSelect } from './ui';

export function TaskDetails({ task, project, members, canEdit, canMove, save }: {
  task: TaskDto; project: ProjectDto; members: MemberDto[]; canEdit: boolean; canMove: boolean;
  save: (patch: UpdateTaskInput) => Promise<boolean>;
}) {
  const toast = useToast();
  const ready = useUploadsReady();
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
              <h1 className="flex-1 break-words text-xl font-bold leading-snug tracking-tight">{task.title}</h1>
              {canEdit && <button type="button" className="btn btn-sm" onClick={() => { setTitle(task.title); setDescription(task.description); setEditing(true); }}><Icon name="edit" size={13} />Edit</button>}
            </div>
            <div className="markdown break-words text-sm">
              {task.description ? <Markdown>{task.description}</Markdown> : <p className="text-muted">No notes yet.</p>}
            </div>
          </>
        )}
        <p className="mt-1 text-xs text-muted">Raised by {reporter} · {when(task.createdAt)}</p>
      </div>

      <dl className="grid grid-cols-[6rem_1fr] items-center gap-x-3 gap-y-3 rounded-xl border border-line bg-sunken/40 p-3.5 text-xs text-muted">
        <dt>Status</dt><dd><StatusSelect statuses={project.statuses} value={task.status} disabled={!canMove} onChange={(status) => void save({ status })} /></dd>
        <dt>Severity</dt><dd><SeveritySelect disabled={!canEdit} value={task.priority} onChange={(priority) => void save({ priority })} /></dd>
        <dt>Deadline</dt><dd><DeadlinePicker value={task.dueDate} disabled={!canEdit} done={task.status === 'done'} onChange={(dueDate) => void save({ dueDate })} /></dd>
        <dt>Assignees</dt><dd><MemberPicker disabled={!canEdit} members={members.filter((m) => m.role !== 'viewer')} value={task.assignees} onChange={(assignees) => void save({ assignees })} /></dd>
        <dt>Labels</dt><dd>
          <input className="field py-1.5 text-xs text-fg" aria-label="Labels" disabled={!canEdit} placeholder="bug, mobile" value={labels} onChange={(e) => setLabels(e.target.value)}
            onBlur={() => void save({ labels: parseLabels(labels) })} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
        </dd>
      </dl>

      <div className="space-y-2">
        <span className="label">Attachments</span>
        {task.voiceNote && (
          <div className="flex flex-wrap items-center gap-2">
            <AudioPlayer src={task.voiceNote.url} duration={task.voiceNote.duration} />
            {canEdit && <button type="button" className="btn btn-danger btn-sm" onClick={() => confirm('Remove the voice note?') && void save({ voiceNote: null })}>Remove</button>}
          </div>
        )}
        <ImageGrid images={task.images} onRemove={canEdit ? (id) => confirm('Remove this image?') && void save({ images: task.images.filter((i) => i.publicId !== id) }) : undefined} />
        <Placeholders items={task.placeholders} onRemove={canEdit ? (index) => void save({ placeholders: task.placeholders.filter((_, i) => i !== index) }) : undefined} />
        {!task.voiceNote && !task.images.length && !task.placeholders.length && <p className="text-[13px] text-muted">None.</p>}
        {canEdit && (ready ? (
          <details>
            <summary className="text-[13px] font-semibold text-accent">Add attachments</summary>
            <div className="mt-2 space-y-2">
              <VoiceRecorder value={voice} onChange={setVoice} />
              <ImagePicker files={files} onChange={(next) => setFiles(next.slice(0, LIMITS.images - task.images.length))} />
              <button type="button" className="btn btn-primary" disabled={uploading || (!files.length && !voice)} onClick={() => void attach()}>
                {uploading ? 'Uploading…' : 'Upload'}
              </button>
            </div>
          </details>
        ) : <p className="text-xs text-muted">Uploads switch on once media storage is connected.</p>)}
      </div>
    </div>
  );
}
