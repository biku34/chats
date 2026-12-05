'use client';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { createTaskSchema, LIMITS, PRIORITIES, PRIORITY_LABELS, type CreateTaskInput, type Priority, type ProjectDto, type TaskDto } from '@/shared';
import { api, errorText } from '@/lib/api';
import { fromDateInput, parseLabels } from '@/lib/format';
import { useMembers } from '@/lib/queries';
import { upload } from '@/lib/uploads';
import { VoiceRecorder, type Recording } from './audio';
import { ImagePicker } from './images';
import { upsertTask } from './task-cache';
import { ErrorNote, MemberPicker, Modal, PRIORITY_STYLE } from './ui';

export function PrioritySelect({ value, onChange, disabled }: { value: Priority; onChange: (p: Priority) => void; disabled?: boolean }) {
  return (
    <fieldset disabled={disabled} className="flex flex-wrap gap-1.5">
      <legend className="sr-only">Priority</legend>
      {PRIORITIES.map((p) => (
        <label key={p} className={`cursor-pointer rounded-md border px-2.5 py-1 text-sm has-focus-visible:outline-2 ${value === p ? `border-current font-semibold ${PRIORITY_STYLE[p].className}` : 'border-line text-muted'}`}>
          <input type="radio" name="priority" className="sr-only" checked={value === p} onChange={() => onChange(p)} />
          <span aria-hidden="true">{PRIORITY_STYLE[p].icon} </span>{PRIORITY_LABELS[p]}
        </label>
      ))}
    </fieldset>
  );
}

export function CreateTaskModal({ project, onClose }: { project: ProjectDto; onClose: () => void }) {
  const client = useQueryClient();
  const members = useMembers(project.workspaceId).data ?? [];
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<Priority>('medium');
  const [status, setStatus] = useState('todo');
  const [assignees, setAssignees] = useState<string[]>([]);
  const [due, setDue] = useState('');
  const [labels, setLabels] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [voice, setVoice] = useState<Recording | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const draft: CreateTaskInput = { title, description, priority, status, assignees, labels: parseLabels(labels), dueDate: fromDateInput(due) };
    const check = createTaskSchema.safeParse(draft);
    if (!check.success) return setError(check.error.issues[0]!.message);
    setError('');
    try {
      setBusy(files.length || voice ? 'Uploading…' : 'Creating…');
      const images = await Promise.all(files.map((f) => upload(project.workspaceId, 'image', f)));
      const voiceNote = voice ? await upload(project.workspaceId, 'audio', voice.blob, voice.duration) : null;
      setBusy('Creating…');
      const { task } = await api<{ task: TaskDto }>(`/projects/${project.id}/tasks`, { method: 'POST', body: { ...draft, images, voiceNote } });
      upsertTask(client, task);
      onClose();
    } catch (err) {
      setError(errorText(err));
      setBusy('');
    }
  }

  return (
    <Modal title={`New task in ${project.key}`} onClose={onClose}>
      <form onSubmit={submit} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) e.currentTarget.requestSubmit(); }} className="space-y-3">
        <input autoFocus className="field text-base" aria-label="Title" placeholder="What needs doing?" maxLength={LIMITS.title} value={title} onChange={(e) => setTitle(e.target.value)} />
        <PrioritySelect value={priority} onChange={setPriority} />
        <VoiceRecorder value={voice} onChange={setVoice} />
        <ImagePicker files={files} onChange={setFiles} />
        <textarea className="field min-h-20" aria-label="Description" placeholder="Description (Markdown, optional)" maxLength={LIMITS.description} value={description} onChange={(e) => setDescription(e.target.value)} />
        <div className="grid gap-3 sm:grid-cols-3">
          <label><span className="label">Status</span>
            <select className="field" value={status} onChange={(e) => setStatus(e.target.value)}>{project.statuses.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          </label>
          <label><span className="label">Due date</span><input type="date" className="field" value={due} onChange={(e) => setDue(e.target.value)} /></label>
          <label><span className="label">Labels</span><input className="field" placeholder="bug, mobile" value={labels} onChange={(e) => setLabels(e.target.value)} /></label>
        </div>
        <div><span className="label">Assignees</span><MemberPicker members={members.filter((m) => m.role !== 'viewer')} value={assignees} onChange={setAssignees} /></div>
        <ErrorNote>{error}</ErrorNote>
        <div className="flex items-center justify-end gap-2">
          <span className="mr-auto hidden text-xs text-muted sm:inline">Ctrl/⌘ + Enter to create</span>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={Boolean(busy) || !title.trim()}>{busy || 'Create task'}</button>
        </div>
      </form>
    </Modal>
  );
}
