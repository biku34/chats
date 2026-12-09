'use client';
import { useQueryClient } from '@tanstack/react-query';
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import {
  createTaskSchema, IMAGE_MIME, LIMITS, PRIORITIES, PRIORITY_LABELS,
  type CreateTaskInput, type Priority, type ProjectDto, type TaskDto,
} from '@/shared';
import { api, errorText } from '@/lib/api';
import { useMembers } from '@/lib/queries';
import { imageProblem, upload } from '@/lib/uploads';
import { VoiceRecorder, type Recording } from './audio';
import { DeadlinePicker } from './date-picker';
import { Icon } from './icons';
import { upsertTask } from './task-cache';
import { ErrorNote, MemberPicker, Modal, Popover, SEVERITY, SeverityIcon } from './ui';

export interface ComposerHandle { focus: () => void }

interface Props {
  project: ProjectDto;
  /** People pre-selected as assignees, for a direct conversation. */
  assign?: string[];
  placeholder?: string;
  autoFocus?: boolean;
  popoverSide?: 'top' | 'bottom';
  onCreated?: (task: TaskDto) => void;
  /** Keeps the details box open and insists on someone to do the work. */
  assignment?: boolean;
}

/** Writes a ticket the way a message is written: a line of text, with details one tap away. */
export const TicketComposer = forwardRef<ComposerHandle, Props>(function TicketComposer(
  { project, assign, placeholder, autoFocus, popoverSide = 'top', onCreated, assignment }, ref,
) {
  const client = useQueryClient();
  const members = useMembers(project.workspaceId).data ?? [];
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [noteOpen, setNoteOpen] = useState(false);
  const [priority, setPriority] = useState<Priority>('medium');
  const [assignees, setAssignees] = useState<string[]>(assign ?? []);
  const [due, setDue] = useState<string | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [voices, setVoices] = useState<Recording[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [missingDue, setMissingDue] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(ref, () => ({ focus: () => input.current?.focus() }), []);
  useEffect(() => setAssignees(assign ?? []), [assign?.join()]);
  const previews = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews]);

  function addFiles(list: Iterable<File>) {
    const incoming = [...list];
    const problem = incoming.map(imageProblem).find(Boolean);
    const next = [...files, ...incoming.filter((f) => !imageProblem(f))];
    setError(problem ?? (next.length > LIMITS.images ? `Up to ${LIMITS.images} photos per ticket` : ''));
    setFiles(next.slice(0, LIMITS.images));
  }

  const hasContent = Boolean(title.trim() || note.trim() || files.length || voices.length);

  async function submit() {
    if (busy || !hasContent) return;
    if (assignment && !assignees.length) return setError('Choose who this task is for');
    if (!due) { setMissingDue(true); return setError('Choose a deadline'); }
    // A task may be only pictures or a voice note, so it is named from what it holds.
    const name = title.trim() || note.trim().split('\n')[0]!.slice(0, LIMITS.title) || (voices.length ? 'Voice note task' : 'Photo task');
    const draft: CreateTaskInput = { title: name, description: note, priority, assignees, dueDate: due };
    const check = createTaskSchema.safeParse(draft);
    if (!check.success) return setError(check.error.issues[0]!.message);
    setBusy(true);
    setError('');
    try {
      // Photos and voice notes all upload side by side.
      const [images, voiceNotes] = await Promise.all([
        Promise.all(files.map((f) => upload(project.workspaceId, 'image', f))),
        Promise.all(voices.map((v) => upload(project.workspaceId, 'audio', v.blob, v.duration))),
      ]);
      const body: CreateTaskInput = { ...draft, images, voiceNotes };
      const { task } = await api<{ task: TaskDto }>(`/projects/${project.id}/tasks`, { method: 'POST', body });
      upsertTask(client, task);
      setTitle(''); setNote(''); setNoteOpen(false); setPriority('medium');
      setAssignees(assign ?? []); setDue(null); setFiles([]); setVoices([]); setVoiceOpen(false);
      onCreated?.(task);
      requestAnimationFrame(() => input.current?.focus());
    } catch (err) {
      setError(errorText(err));
    }
    setBusy(false);
  }

  return (
    <form
      onSubmit={(e) => { e.preventDefault(); void submit(); }}
      onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void submit(); } }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => { e.preventDefault(); addFiles(e.dataTransfer.files); }}
      className="rounded-2xl border border-line bg-raised shadow-lift focus-within:border-accent/60 focus-within:ring-3 focus-within:ring-accent/10"
    >
      <textarea
        ref={input} autoFocus={autoFocus} rows={1} aria-label="Task title" maxLength={LIMITS.title}
        placeholder={placeholder ?? 'What needs doing?'} value={title}
        onChange={(e) => setTitle(e.target.value.replace(/\n/g, ' '))}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.nativeEvent.isComposing) { e.preventDefault(); void submit(); } }}
        className="block max-h-28 w-full resize-none bg-transparent px-4 pb-1.5 pt-3.5 text-[15px] font-medium [field-sizing:content] placeholder:font-normal placeholder:text-faint focus:outline-none"
      />
      {(noteOpen || assignment) && (
        <textarea
          autoFocus={noteOpen} aria-label="Notes" maxLength={LIMITS.description} placeholder="Details, steps, links…" value={note}
          onChange={(e) => setNote(e.target.value)}
          className="block max-h-40 min-h-16 w-full animate-rise resize-y bg-transparent px-4 py-1.5 text-sm placeholder:text-faint focus:outline-none"
        />
      )}
      {(files.length > 0 || voiceOpen) && (
        <div className="space-y-2 px-4 py-2">
          {files.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {files.map((f, i) => (
                <li key={previews[i]} className="relative animate-pop">
                  <img src={previews[i]} alt={f.name} className="size-16 rounded-lg border border-line object-cover" />
                  <button type="button" aria-label={`Remove ${f.name}`} className="absolute -right-1.5 -top-1.5 flex size-6 items-center justify-center rounded-full border border-line bg-raised shadow-soft" onClick={() => setFiles(files.filter((_, j) => j !== i))}><Icon name="x" size={12} /></button>
                </li>
              ))}
            </ul>
          )}
          {(voiceOpen || voices.length > 0) && <VoiceRecorder value={voices} onChange={setVoices} />}
        </div>
      )}
      <div className="px-3"><ErrorNote>{error}</ErrorNote></div>
      <div className={`flex items-center gap-1.5 p-2.5 ${assignment ? 'flex-wrap' : ''}`}>
        {/* An assignment keeps every option in view. Elsewhere phones get one swipeable row, so the composer stays short. */}
        <div className={`flex flex-1 gap-1.5 p-0.5 [&>*]:shrink-0 ${assignment ? 'min-w-64 flex-wrap' : 'min-w-0 overflow-x-auto [scrollbar-width:none] sm:flex-wrap'}`}>
        <Popover label="Priority" side={popoverSide} panel="sm:w-44" className="chip"
          trigger={<><SeverityIcon priority={priority} /><span className={SEVERITY[priority].text}>{PRIORITY_LABELS[priority]}</span></>}>
          {(close) => PRIORITIES.map((p) => (
            <button key={p} type="button" className="menu-item" aria-pressed={p === priority} onClick={() => { setPriority(p); close(); }}>
              <SeverityIcon priority={p} /><span className="flex-1">{PRIORITY_LABELS[p]}</span>{p === priority && <Icon name="check" className="text-accent" />}
            </button>
          ))}
        </Popover>
        <DeadlinePicker required invalid={missingDue && !due} value={due} onChange={(d) => { setDue(d); if (d) { setMissingDue(false); setError(''); } }} side={popoverSide} />
        <MemberPicker members={members.filter((m) => m.role !== 'viewer')} value={assignees} onChange={setAssignees} side={popoverSide} />
        <label className={`chip cursor-pointer focus-within:outline-2 ${files.length ? 'chip-on' : ''}`}>
          <Icon name="image" size={14} />{files.length ? `${files.length} photo${files.length > 1 ? 's' : ''}` : 'Photos'}
          <input type="file" multiple accept={IMAGE_MIME.join(',')} className="sr-only" onChange={(e) => { addFiles(e.target.files ?? []); e.target.value = ''; }} />
        </label>
        <button type="button" className={`chip ${voiceOpen || voices.length ? 'chip-on' : ''}`} aria-pressed={voiceOpen || voices.length > 0}
          onClick={() => { if (!voices.length) setVoiceOpen(!voiceOpen); }}><Icon name="mic" size={14} />{voices.length ? `${voices.length} voice note${voices.length > 1 ? 's' : ''}` : 'Voice'}</button>
        {!assignment && <button type="button" className={`chip ${noteOpen || note ? 'chip-on' : ''}`} aria-pressed={noteOpen} onClick={() => setNoteOpen(!noteOpen)}><Icon name="note" size={14} />Notes</button>}
        </div>
        <button className={`btn btn-primary shrink-0 self-end rounded-full px-3 sm:px-4 ${assignment ? 'ml-auto max-sm:w-full' : ''}`} aria-label="Post task" disabled={busy || !hasContent}>
          {busy ? <span className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" /> : <Icon name="send" />}
          <span className={assignment ? '' : 'hidden sm:inline'}>{busy ? 'Posting' : 'Post task'}</span>
        </button>
      </div>
    </form>
  );
});

export function CreateTaskModal({ project, assign, onClose }: { project: ProjectDto; assign?: string[]; onClose: () => void }) {
  return (
    <Modal title={`New ticket · ${project.name}`} onClose={onClose}>
      <TicketComposer project={project} assign={assign} autoFocus popoverSide="bottom" placeholder="What needs doing?" onCreated={onClose} />
    </Modal>
  );
}
