'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import { PRIORITIES, type MemberDto, type ProjectDto, type Role, type TaskDto } from '@/shared';
import { AudioPlayer } from '@/components/audio';
import { Icon } from '@/components/icons';
import { ImageGrid, ImagePicker, Placeholders } from '@/components/images';
import { useToast } from '@/components/providers';
import { PageTitle, Shell } from '@/components/shell';
import { removeTask, tasksKey, upsertTask } from '@/components/task-cache';
import { TicketComposer } from '@/components/ticket-composer';
import { Deadline } from '@/components/ticket-stream';
import { TicketView } from '@/components/ticket-view';
import { Avatar, Empty, ErrorNote, Loading, PriorityBadge, SEVERITY } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { upload } from '@/lib/uploads';
import { when } from '@/lib/format';
import { useMe, useMembers, useProjects, useWorkspaces } from '@/lib/queries';
import { useLiveEvents, useRoom } from '@/lib/realtime';

export default function DashboardPage() {
  const { workspaceId } = useParams<{ workspaceId: string }>()!;
  const me = useMe().data;
  const role = useWorkspaces().data?.find((w) => w.id === workspaceId)?.role;
  const projects = useProjects(workspaceId);
  const members = useMembers(workspaceId);
  const project = projects.data?.find((p) => !p.archived);
  const failed = projects.error ?? members.error;
  const admin = role === 'owner' || role === 'admin';

  return (
    <Shell workspaceId={workspaceId} title={<PageTitle sub={admin ? 'Tasks you hand out' : 'Tasks assigned to you'}>Dashboard</PageTitle>}>
      <ErrorNote>{failed && errorText(failed)}</ErrorNote>
      {!failed && (!me || !role || !projects.data || !members.data) && <Loading />}
      {projects.data && !project && <Empty icon="board" title="Nothing here yet">This workspace has no task list. Create a new workspace to get one.</Empty>}
      {me && role && project && members.data && <Dashboard project={project} members={members.data} meId={me.id} role={role} />}
    </Shell>
  );
}

function Dashboard({ project, members, meId, role }: { project: ProjectDto; members: MemberDto[]; meId: string; role: Role }) {
  const client = useQueryClient();
  const toast = useToast();
  const admin = role === 'owner' || role === 'admin';
  const tasks = useQuery({
    queryKey: tasksKey(project.id),
    queryFn: () => api<{ tasks: TaskDto[] }>(`/projects/${project.id}/tasks?limit=1000`).then((r) => r.tasks),
  });
  const [tab, setTab] = useState<'open' | 'done'>('open');
  const [openId, setOpenId] = useState<string | null>(null);
  // On phones the new task opens as a full-screen sheet, so the list gets the whole screen.
  const [composing, setComposing] = useState(false);
  const [saving, setSaving] = useState('');
  // The task being marked done with optional photos of the finished work.
  const [finishing, setFinishing] = useState<string | null>(null);
  const [proofFiles, setProofFiles] = useState<File[]>([]);
  const [proofNote, setProofNote] = useState('');
  const startFinish = (id: string | null) => { setFinishing(id); setProofFiles([]); setProofNote(''); };
  const workers = members.filter((m) => m.role === 'member');
  // With a single person to hand work to, they are chosen already.
  const assign = useMemo(() => (workers.length === 1 ? [workers[0]!.userId] : undefined), [workers.map((w) => w.userId).join()]);

  useRoom('project', project.id, () => void client.invalidateQueries({ queryKey: tasksKey(project.id) }));
  const merge = (t: TaskDto) => { if (t.projectId === project.id) upsertTask(client, t); };
  useLiveEvents({
    'task:created': merge,
    'task:updated': merge,
    'task:moved': merge,
    'task:deleted': ({ id }: { id: string }) => removeTask(client, project.id, id),
  });

  async function setDone(task: TaskDto, done: boolean, proof?: { files: File[]; note: string }) {
    setSaving(task.id);
    try {
      const images = proof ? await Promise.all(proof.files.map((f) => upload(project.workspaceId, 'image', f))) : [];
      const body = { status: done ? 'done' : 'todo', ...(proof && (images.length || proof.note.trim()) ? { proof: { images, note: proof.note.trim() } } : {}) };
      const result = await api<{ task: TaskDto }>(`/tasks/${task.id}/move`, { method: 'PATCH', body });
      upsertTask(client, result.task);
      if (finishing === task.id) startFinish(null);
      toast(done ? `${task.key} marked done` : `${task.key} reopened`);
    } catch (err) {
      toast(errorText(err));
    }
    setSaving('');
  }

  const mine = (tasks.data ?? []).filter((t) => admin || role === 'viewer' || t.assignees.includes(meId));
  const open = mine
    .filter((t) => t.status !== 'done')
    .sort((a, b) => PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority) || b.createdAt.localeCompare(a.createdAt));
  const done = mine.filter((t) => t.status === 'done').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const list = tab === 'open' ? open : done;
  const nameOf = (id: string) => members.find((m) => m.userId === id)?.name ?? 'Former user';

  const tabButton = (id: typeof tab, label: string, count: number) => (
    <button type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
      className={`inline-flex h-9 flex-1 items-center justify-center gap-2 rounded-lg text-[13px] font-semibold pointer-coarse:h-11 ${tab === id ? 'bg-raised shadow-soft' : 'text-muted hover:text-fg'}`}>
      {label}<span className={`rounded-full px-2 text-[11px] tabular-nums ${tab === id ? 'bg-accent/12 text-accent' : 'bg-raised'}`}>{count}</span>
    </button>
  );

  return (
    // Wide screens: the new task stays put on the left while the list scrolls on the right.
    <div className={`mx-auto flex flex-col gap-5 ${admin ? 'max-w-2xl pb-20 lg:grid lg:h-full lg:max-w-7xl lg:grid-rows-[minmax(0,1fr)] lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-6 lg:pb-0' : 'max-w-2xl'}`}>
      {admin && (
        <section aria-label="New task" className="hidden space-y-2 lg:block lg:min-h-0 lg:overflow-y-auto lg:p-1">
          <h2 className="eyebrow hidden lg:flex lg:h-11 lg:items-center">New task</h2>
          {!workers.length && (
            <p className="rounded-xl border border-accent/30 bg-accent/8 p-3 text-[13px]">
              Add the person who will do the work first. <Link className="font-semibold text-accent underline" href={`/w/${project.workspaceId}/people`}>Open Team</Link>
            </p>
          )}
          <TicketComposer assignment project={project} assign={assign} popoverSide="bottom" onCreated={() => setTab('open')} />
        </section>
      )}

      <section aria-label="Tasks" className={`flex flex-col gap-3 ${admin ? 'lg:min-h-0' : ''}`}>
        {/* Stays in reach while the list moves under it, whether the page or the column is scrolling. */}
        <div className={`sticky -top-3 z-10 -mx-3 -my-2 shrink-0 bg-bg px-3 py-2 sm:-top-6 sm:-mx-6 sm:px-6 ${admin ? 'lg:static lg:m-0 lg:p-0' : ''}`}>
          <div role="tablist" className="flex gap-1 rounded-xl bg-sunken p-1">
            {tabButton('open', admin ? 'Open' : 'To do', open.length)}
            {tabButton('done', 'Done', done.length)}
          </div>
        </div>

        <div className={`space-y-3 ${admin ? 'lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:overscroll-contain lg:p-1 lg:pb-4' : ''}`}>
          <ErrorNote>{tasks.error && errorText(tasks.error)}</ErrorNote>
          {tasks.isLoading && <Loading />}
          {tasks.data && !list.length && (
            <Empty icon="check" title={tab === 'done' ? 'Nothing finished yet' : admin ? 'No open tasks' : 'You’re all caught up'}>
              {tab === 'open' ? (admin ? 'Post a task and it appears here.' : 'New tasks assigned to you appear here automatically.') : 'Completed tasks are listed here.'}
            </Empty>
          )}

          <ul className="space-y-3">
            {list.map((t) => {
              const finished = t.status === 'done';
              // Only the person doing the work says it is done; whoever handed it out can send it back.
              const canFinish = t.assignees.includes(meId);
              const canReopen = canFinish || admin;
              return (
                <li key={t.id} className="card relative animate-rise overflow-hidden transition-shadow hover:shadow-lift">
                  <span aria-hidden="true" className={`absolute inset-y-0 left-0 w-1 ${finished ? 'bg-emerald-500' : SEVERITY[t.priority].bar}`} />
                  <div className="space-y-3 p-4 pl-5">
                    <div className="flex flex-wrap items-center gap-2">
                      <PriorityBadge priority={t.priority} />
                      {finished
                        ? <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/12 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300"><Icon name="check" size={12} />Done · {when(t.updatedAt)}</span>
                        : <Deadline task={t} />}
                      <span className="ml-auto font-mono text-[11px] text-faint">{t.key}</span>
                    </div>
                    <div>
                      <h2 className={`break-words text-base font-semibold leading-snug ${finished ? 'text-muted' : ''}`}>{t.title}</h2>
                      {t.description && t.description !== t.title && <p className="mt-1 whitespace-pre-line break-words text-sm text-muted">{t.description}</p>}
                    </div>
                    <ImageGrid images={t.images} />
                    {t.voiceNote && <AudioPlayer src={t.voiceNote.url} duration={t.voiceNote.duration} />}
                    <Placeholders items={t.placeholders} />
                    {t.completion && (
                      <div className="space-y-2 rounded-xl border border-emerald-500/25 bg-emerald-500/6 p-3">
                        <p className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300"><Icon name="check" size={12} />Finished by {nameOf(t.completion.by)} · {when(t.completion.at)}</p>
                        {t.completion.note && <p className="whitespace-pre-line break-words text-sm">{t.completion.note}</p>}
                        <ImageGrid images={t.completion.images} />
                      </div>
                    )}
                    {finishing === t.id && (
                      <div className="animate-rise space-y-2.5 rounded-xl border border-line bg-sunken/60 p-3">
                        <p className="text-[13px] font-semibold">Mark as done</p>
                        <ImagePicker files={proofFiles} onChange={setProofFiles} prompt="Add photos of the finished work (optional)" />
                        <textarea className="field min-h-16 resize-y" maxLength={4000} placeholder="Add a note (optional)" aria-label="Note" value={proofNote} onChange={(e) => setProofNote(e.target.value)} />
                        <div className="flex gap-2 max-sm:[&>*]:flex-1 sm:justify-end">
                          <button type="button" className="btn" disabled={saving === t.id} onClick={() => startFinish(null)}>Cancel</button>
                          <button type="button" className="btn btn-primary" disabled={saving === t.id} onClick={() => void setDone(t, true, { files: proofFiles, note: proofNote })}>
                            <Icon name="check" />{saving === t.id ? (proofFiles.length ? 'Uploading…' : 'Saving…') : 'Mark done'}
                          </button>
                        </div>
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
                      <span className="flex min-w-0 items-center gap-2 text-xs text-muted">
                        <Avatar size="sm" name={nameOf(admin ? t.assignees[0] ?? t.reporterId : t.reporterId)} />
                        <span className="truncate">{admin ? (t.assignees.length ? `For ${t.assignees.map(nameOf).join(', ')}` : 'Unassigned') : `From ${nameOf(t.reporterId)}`} · {when(t.createdAt)}</span>
                      </span>
                      <span className="ml-auto flex gap-2">
                        <button type="button" className="btn btn-ghost" onClick={() => setOpenId(t.id)}><Icon name="chat" />{t.commentCount || 'Reply'}</button>
                        {finished
                          ? canReopen && <button type="button" className="btn" disabled={saving === t.id} onClick={() => void setDone(t, false)}>Reopen</button>
                          : canFinish
                            ? finishing !== t.id && <button type="button" className="btn btn-primary" disabled={saving === t.id} onClick={() => startFinish(t.id)}><Icon name="check" />Done</button>
                            : admin && <span className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-sunken px-3 text-xs font-medium text-muted pointer-coarse:h-11"><span className="size-1.5 animate-pulse rounded-full bg-amber-500" />In progress</span>}
                      </span>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      {admin && !composing && (
        <button type="button" onClick={() => setComposing(true)}
          className="btn btn-primary fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] right-[max(1rem,env(safe-area-inset-right))] z-30 h-12 animate-pop rounded-full px-5 text-sm shadow-lift lg:hidden">
          <Icon name="plus" size={18} />New task
        </button>
      )}
      {admin && composing && (
        <div role="dialog" aria-modal="true" aria-label="New task" className="safe-top fixed inset-0 z-40 flex animate-rise flex-col bg-bg lg:hidden"
          onKeyDown={(e) => e.key === 'Escape' && setComposing(false)}>
          <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line bg-panel px-2.5">
            <button type="button" className="btn btn-ghost btn-icon" aria-label="Close" onClick={() => setComposing(false)}><Icon name="x" size={20} /></button>
            <h2 className="text-sm font-semibold">New task</h2>
          </header>
          <div className="safe-bottom min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
            {!workers.length && (
              <p className="rounded-xl border border-accent/30 bg-accent/8 p-3 text-[13px]">
                Add the person who will do the work first. <Link className="font-semibold text-accent underline" href={`/w/${project.workspaceId}/people`}>Open Team</Link>
              </p>
            )}
            <TicketComposer assignment autoFocus project={project} assign={assign} popoverSide="bottom" onCreated={() => { setTab('open'); setComposing(false); }} />
          </div>
        </div>
      )}

      {openId && (
        <div className="fixed inset-0 z-40">
          <button type="button" aria-label="Close task" className="absolute inset-0 animate-fade bg-black/50" onClick={() => setOpenId(null)} />
          <aside className="safe-bottom safe-top absolute inset-y-0 right-0 w-full animate-slide bg-panel pr-[env(safe-area-inset-right)] shadow-lift sm:w-[28rem]">
            <TicketView key={openId} taskId={openId} onClose={() => setOpenId(null)} onGone={() => setOpenId(null)} />
          </aside>
        </div>
      )}
    </div>
  );
}
