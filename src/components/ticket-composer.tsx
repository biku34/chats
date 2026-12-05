'use client';
import { useQueryClient } from '@tanstack/react-query';
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import {
  createTaskSchema, IMAGE_MIME, LIMITS, PRIORITIES, PRIORITY_LABELS,
  type CreateTaskInput, type Placeholder, type Priority, type ProjectDto, type TaskDto,
} from '@/shared';
import { api, errorText } from '@/lib/api';
import { clock, parseLabels } from '@/lib/format';
import { useMembers, useUploadsReady } from '@/lib/queries';
import { imageProblem, upload } from '@/lib/uploads';
import { VoiceRecorder, type Recording } from './audio';
import { DeadlinePicker } from './date-picker';
import { Icon } from './icons';
import { upsertTask } from './task-cache';
import { ErrorNote, MemberPicker, Modal, Popover, SEVERITY, SeverityIcon, StatusSelect } from './ui';

export interface ComposerHandle { focus: () => void }

interface Props {
  project: ProjectDto;
  /** People pre-selected as assignees, for a direct conversation. */
  assign?: string[];
  placeholder?: string;
  autoFocus?: boolean;
  popoverSide?: 'top' | 'bottom';
  onCreated?: (task: TaskDto) => void;
}

/** Writes a ticket the way a message is written: a line of text, with details one tap away. */
export const TicketComposer = forwardRef<ComposerHandle, Props>(function TicketComposer(
  { project, assign, placeholder, autoFocus, popoverSide = 'top', onCreated }, ref,
) {
  const client = useQueryClient();
  const members = useMembers(project.workspaceId).data ?? [];
  const ready = useUploadsReady();
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [noteOpen, setNoteOpen] = useState(false);
  const [priority, setPriority] = useState<Priority>('medium');
  const [status, setStatus] = useState('todo');
  const [assignees, setAssignees] = useState<string[]>(assign ?? []);
  const [due, setDue] = useState<string | null>(null);
  const [labels, setLabels] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [voice, setVoice] = useState<Recording | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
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

  async function submit() {
    if (busy || !title.trim()) return;
    const draft: CreateTaskInput = { title, description: note, priority, status, assignees, labels: parseLabels(labels), dueDate: due };
    const check = createTaskSchema.safeParse(draft);
    if (!check.success) return setError(check.error.issues[0]!.message);
    setBusy(true);
    setError('');
    try {
      const body: CreateTaskInput = { ...draft };
      if (ready) {
        body.images = await Promise.all(files.map((f) => upload(project.workspaceId, 'image', f)));
        body.voiceNote = voice ? await upload(project.workspaceId, 'audio', voice.blob, voice.duration) : null;
      } else {
        const placeholders: Placeholder[] = files.map((f) => ({ kind: 'image', name: f.name.slice(0, 120) || 'Photo' }));
        if (voice) placeholders.push({ kind: 'audio', name: 'Voice note', duration: Math.min(voice.duration, LIMITS.voiceSeconds) });
        body.placeholders = placeholders;
      }
      const { task } = await api<{ task: TaskDto }>(`/projects/${project.id}/tasks`, { method: 'POST', body });
      upsertTask(client, task);
      setTitle(''); setNote(''); setNoteOpen(false); setPriority('medium'); setStatus('todo');
      setAssignees(assign ?? []); setDue(null); setLabels(''); setFiles([]); setVoice(null); setVoiceOpen(false);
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
        ref={input} autoFocus={autoFocus} rows={1} aria-label="Ticket title" maxLength={LIMITS.title}
        placeholder={placeholder ?? 'Describe a task to create a ticket…'} value={title}
        onChange={(e) => setTitle(e.target.value.replace(/\n/g, ' '))}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.nativeEvent.isComposing) { e.preventDefault(); void submit(); } }}
        className="block max-h-28 w-full resize-none bg-transparent px-4 pb-1.5 pt-3.5 text-[15px] font-medium [field-sizing:content] placeholder:font-normal placeholder:text-faint focus:outline-none"
      />
      {noteOpen && (
        <textarea
          autoFocus aria-label="Notes" maxLength={LIMITS.description} placeholder="Notes, context, steps… (Markdown works)" value={note}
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
          {voiceOpen && <VoiceRecorder value={voice} onChange={setVoice} />}
          {!ready && <p className="text-xs text-muted">Media storage isn’t connected yet. The ticket keeps a placeholder with the name; the file itself isn’t saved.</p>}
        </div>
      )}
      <div className="px-3"><ErrorNote>{error}</ErrorNote></div>
      <div className="flex items-center gap-1.5 p-2.5">
        {/* One swipeable row on phones, so the composer stays short. */}
        <div className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto p-0.5 [scrollbar-width:none] sm:flex-wrap [&>*]:shrink-0">
        <Popover label="Severity" side={popoverSide} panel="sm:w-44" className="chip"
          trigger={<><SeverityIcon priority={priority} /><span className={SEVERITY[priority].text}>{PRIORITY_LABELS[priority]}</span></>}>
          {(close) => PRIORITIES.map((p) => (
            <button key={p} type="button" className="menu-item" aria-pressed={p === priority} onClick={() => { setPriority(p); close(); }}>
              <SeverityIcon priority={p} /><span className="flex-1">{PRIORITY_LABELS[p]}</span>{p === priority && <Icon name="check" className="text-accent" />}
            </button>
          ))}
        </Popover>
        <DeadlinePicker value={due} onChange={setDue} side={popoverSide} />
        <MemberPicker members={members.filter((m) => m.role !== 'viewer')} value={assignees} onChange={setAssignees} side={popoverSide} />
        <label className={`chip cursor-pointer focus-within:outline-2 ${files.length ? 'chip-on' : ''}`}>
          <Icon name="image" size={14} />{files.length ? `${files.length} photo${files.length > 1 ? 's' : ''}` : 'Photo'}
          <input type="file" multiple accept={IMAGE_MIME.join(',')} className="sr-only" onChange={(e) => { addFiles(e.target.files ?? []); e.target.value = ''; }} />
        </label>
        <button type="button" className={`chip ${voiceOpen ? 'chip-on' : ''}`} aria-pressed={voiceOpen} onClick={() => { setVoiceOpen(!voiceOpen); setVoice(null); }}><Icon name="mic" size={14} />Voice</button>
        <button type="button" className={`chip ${noteOpen || note ? 'chip-on' : ''}`} aria-pressed={noteOpen} onClick={() => setNoteOpen(!noteOpen)}><Icon name="note" size={14} />Notes</button>
        <Popover label="More options" side={popoverSide} panel="sm:w-64" className={`chip ${labels || status !== 'todo' ? 'chip-on' : ''}`} trigger={<><Icon name="tag" size={14} />More</>}>
          {() => (
            <div className="space-y-3 p-1.5">
              <label className="block"><span className="label">Labels</span><input className="field" placeholder="bug, mobile" value={labels} onChange={(e) => setLabels(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()} /></label>
              <div><span className="label">Starts in</span><StatusSelect statuses={project.statuses} value={status} onChange={setStatus} /></div>
            </div>
          )}
        </Popover>
        </div>
        <button className="btn btn-primary shrink-0 self-end rounded-full px-3 sm:px-4" aria-label="Create ticket" disabled={busy || !title.trim()}>
          {busy ? <span className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" /> : <Icon name="send" />}
          <span className="hidden sm:inline">{busy ? 'Creating' : 'Create ticket'}</span>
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
