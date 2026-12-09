'use client';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { memo, useCallback, useMemo, useState } from 'react';
import { DONE_PAGE, PRIORITIES, type DashboardDto, type MemberDto, type ProjectDto, type Role, type TaskDto } from '@/shared';
import { AudioPlayer } from '@/components/audio';
import { Icon } from '@/components/icons';
import { ImageGrid, ImagePicker, Placeholders } from '@/components/images';
import { useToast } from '@/components/providers';
import { PageTitle, Shell } from '@/components/shell';
import { removeTask, tasksKey, upsertTask } from '@/components/task-cache';
import { TicketComposer } from '@/components/ticket-composer';
import { Deadline } from '@/components/deadline';
import { TicketView } from '@/components/ticket-view';
import { Avatar, Empty, ErrorNote, PriorityBadge, SEVERITY, Skeleton } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { deadlineLabel } from '@/components/date-picker';
import { lateness, when } from '@/lib/format';
import { useMe, useWorkspaces } from '@/lib/queries';
import { useLiveEvents, useRoom } from '@/lib/realtime';
import { upload } from '@/lib/uploads';

interface DoneMeta { total: number; loaded: number }
const dashboardKey = (workspaceId: string) => ['dashboard', workspaceId] as const;
const doneKey = (projectId: string) => ['done-meta', projectId] as const;

/**
 * Loads the whole dashboard in one request and files each part where the rest of the app reads it
 * (members, the task list), so nothing is fetched twice.
 */
async function loadDashboard(client: QueryClient, workspaceId: string) {
  const data = await api<DashboardDto>(`/workspaces/${workspaceId}/dashboard`);
  client.setQueryData(['members', workspaceId], data.members);
  if (data.project) {
    client.setQueryData(tasksKey(data.project.id), [...data.open, ...data.done]);
    client.setQueryData<DoneMeta>(doneKey(data.project.id), { total: data.doneTotal, loaded: data.done.length });
  }
  return { project: data.project, role: data.role, members: data.members };
}

export default function DashboardPage() {
  const { workspaceId } = useParams<{ workspaceId: string }>()!;
  const client = useQueryClient();
  const me = useMe().data;
  // The role is known from the workspace list straight away; the dashboard request confirms it.
  const listedRole = useWorkspaces().data?.find((w) => w.id === workspaceId)?.role;
  const dash = useQuery({ queryKey: dashboardKey(workspaceId), queryFn: () => loadDashboard(client, workspaceId) });
  const role = dash.data?.role ?? listedRole;
  const admin = role === 'owner' || role === 'admin';

  return (
    <Shell workspaceId={workspaceId} title={<PageTitle sub={role ? (admin ? 'Tasks you hand out' : 'Tasks assigned to you') : ' '}>Dashboard</PageTitle>}>
      <ErrorNote>{dash.error && errorText(dash.error)}</ErrorNote>
      {!dash.error && (!me || !dash.data) && <DashboardSkeleton admin={admin} />}
      {dash.data && !dash.data.project && <Empty icon="board" title="Nothing here yet">This workspace has no task list. Create a new workspace to get one.</Empty>}
      {me && dash.data?.project && (
        <Dashboard workspaceId={workspaceId} project={dash.data.project} members={dash.data.members} meId={me.id} role={dash.data.role} />
      )}
    </Shell>
  );
}

/** The dashboard's shape while it loads, so nothing jumps when it arrives. */
function DashboardSkeleton({ admin }: { admin: boolean }) {
  const cards = (
    <div className="space-y-3">
      <Skeleton className="h-11" />
      {[0, 1, 2].map((i) => (
        <div key={i} className="card space-y-3 p-4" style={{ opacity: 1 - i * 0.25 }}>
          <div className="flex gap-2"><Skeleton className="h-5 w-16 rounded-md" /><Skeleton className="h-5 w-24 rounded-md" /></div>
          <Skeleton className="h-5 w-3/4 rounded-md" />
          <Skeleton className="h-4 w-1/2 rounded-md" />
          <div className="flex items-center justify-between border-t border-line pt-3"><Skeleton className="h-4 w-32 rounded-md" /><Skeleton className="h-9 w-20 rounded-lg" /></div>
        </div>
      ))}
    </div>
  );
  return (
    <div role="status" aria-label="Loading" className={`mx-auto animate-fade ${admin ? 'max-w-2xl lg:grid lg:max-w-7xl lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-6' : 'max-w-2xl'}`}>
      {admin && <div className="hidden space-y-3 lg:block"><Skeleton className="h-11 w-28" /><Skeleton className="h-48 rounded-2xl" /></div>}
      {cards}
    </div>
  );
}

function Dashboard({ workspaceId, project, members, meId, role }: { workspaceId: string; project: ProjectDto; members: MemberDto[]; meId: string; role: Role }) {
  const client = useQueryClient();
  const toast = useToast();
  const admin = role === 'owner' || role === 'admin';
  // Filled by the dashboard request; a resync re-runs that same single request.
  const tasks = useQuery({
    queryKey: tasksKey(project.id),
    queryFn: async () => { await loadDashboard(client, workspaceId); return client.getQueryData<TaskDto[]>(tasksKey(project.id)) ?? []; },
  });
  const doneMeta = useQuery<DoneMeta>({ queryKey: doneKey(project.id), queryFn: () => ({ total: 0, loaded: 0 }), enabled: false });
  const [tab, setTab] = useState<'open' | 'done'>('open');
  const [openId, setOpenId] = useState<string | null>(null);
  // On phones the new task opens as a full-screen sheet, so the list gets the whole screen.
  const [composing, setComposing] = useState(false);
  const [saving, setSaving] = useState('');
  const [finishing, setFinishing] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const workers = useMemo(() => members.filter((m) => m.role === 'member'), [members]);
  // With a single person to hand work to, they are chosen already.
  const assign = useMemo(() => (workers.length === 1 ? [workers[0]!.userId] : undefined), [workers]);
  const names = useMemo(() => new Map(members.map((m) => [m.userId, m.name])), [members]);
  const nameOf = useCallback((id: string) => names.get(id) ?? 'Former user', [names]);

  // A (re)connected live stream may have missed events, so the list is re-read, unless it was just loaded.
  useRoom('project', project.id, () => {
    const age = Date.now() - (client.getQueryState(tasksKey(project.id))?.dataUpdatedAt ?? 0);
    if (age > 5000) void client.invalidateQueries({ queryKey: tasksKey(project.id) });
  });
  const merge = (t: TaskDto) => { if (t.projectId === project.id) upsertTask(client, t); };
  useLiveEvents({
    'task:created': merge,
    'task:updated': merge,
    'task:moved': merge,
    'task:deleted': ({ id }: { id: string }) => removeTask(client, project.id, id),
  });

  const setDone = useCallback(async (task: TaskDto, done: boolean, proof?: { files: File[]; note: string }) => {
    setSaving(task.id);
    try {
      const images = proof ? await Promise.all(proof.files.map((f) => upload(project.workspaceId, 'image', f))) : [];
      const body = { status: done ? 'done' : 'todo', ...(proof && (images.length || proof.note.trim()) ? { proof: { images, note: proof.note.trim() } } : {}) };
      const result = await api<{ task: TaskDto }>(`/tasks/${task.id}/move`, { method: 'PATCH', body });
      upsertTask(client, result.task);
      setFinishing((id) => (id === task.id ? null : id));
      toast(done ? `${task.key} marked done` : `${task.key} reopened`);
    } catch (err) {
      toast(errorText(err));
    }
    setSaving('');
  }, [client, project.workspaceId, toast]);

  const deleteTask = useCallback(async (task: TaskDto) => {
    setSaving(task.id);
    try {
      await api(`/tasks/${task.id}`, { method: 'DELETE' });
      removeTask(client, project.id, task.id);
      if (task.status === 'done') {
        client.setQueryData<DoneMeta>(doneKey(project.id), (m) => m && { total: Math.max(0, m.total - 1), loaded: Math.max(0, m.loaded - 1) });
      }
      toast(`${task.key} deleted`);
    } catch (err) {
      toast(errorText(err));
    }
    setSaving('');
  }, [client, project.id, toast]);

  // Finished work beyond the first page is fetched on request, a page at a time.
  async function loadMoreDone() {
    const meta = doneMeta.data;
    if (!meta || loadingMore) return;
    setLoadingMore(true);
    try {
      const mineOnly = role === 'member' ? `&assignee=${meId}` : '';
      const { tasks: page } = await api<{ tasks: TaskDto[] }>(`/projects/${project.id}/tasks?state=done&sort=updated&limit=${DONE_PAGE}&cursor=${meta.loaded}${mineOnly}`);
      page.forEach((t) => upsertTask(client, t));
      client.setQueryData<DoneMeta>(doneKey(project.id), { total: meta.total, loaded: meta.loaded + page.length });
    } catch (err) {
      toast(errorText(err));
    }
    setLoadingMore(false);
  }

  const { open, done } = useMemo(() => {
    const mine = (tasks.data ?? []).filter((t) => role !== 'member' || t.assignees.includes(meId));
    return {
      open: mine
        .filter((t) => t.status !== 'done')
        .sort((a, b) => PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority) || b.createdAt.localeCompare(a.createdAt)),
      done: mine.filter((t) => t.status === 'done').sort((a, b) => (b.doneAt ?? b.updatedAt).localeCompare(a.doneAt ?? a.updatedAt)),
    };
  }, [tasks.data, role, meId]);
  const list = tab === 'open' ? open : done;
  const doneTotal = Math.max(done.length, doneMeta.data ? doneMeta.data.total + (done.length - doneMeta.data.loaded) : done.length);

  const tabButton = (id: typeof tab, label: string, count: number) => (
    <button type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
      className={`inline-flex h-9 flex-1 items-center justify-center gap-2 rounded-lg text-[13px] font-semibold pointer-coarse:h-11 ${tab === id ? 'bg-raised shadow-soft' : 'text-muted hover:text-fg'}`}>
      {label}<span className={`rounded-full px-2 text-[11px] tabular-nums ${tab === id ? 'bg-accent/12 text-accent' : 'bg-raised'}`}>{count}</span>
    </button>
  );
  const needTeam = !workers.length && (
    <p className="rounded-xl border border-accent/30 bg-accent/8 p-3 text-[13px]">
      Add the person who will do the work first. <Link className="font-semibold text-accent underline" href={`/w/${project.workspaceId}/people`}>Open Team</Link>
    </p>
  );

  return (
    // Wide screens: the new task stays put on the left while the list scrolls on the right.
    <div className={`mx-auto flex flex-col gap-5 ${admin ? 'max-w-2xl pb-20 lg:grid lg:h-full lg:max-w-7xl lg:grid-rows-[minmax(0,1fr)] lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-6 lg:pb-0' : 'max-w-2xl'}`}>
      {admin && (
        <section aria-label="New task" className="hidden space-y-2 lg:block lg:min-h-0 lg:overflow-y-auto lg:p-1">
          <h2 className="eyebrow hidden lg:flex lg:h-11 lg:items-center">New task</h2>
          {needTeam}
          <TicketComposer assignment project={project} assign={assign} popoverSide="bottom" onCreated={() => setTab('open')} />
        </section>
      )}

      <section aria-label="Tasks" className={`flex flex-col gap-3 ${admin ? 'lg:min-h-0' : ''}`}>
        {/* Stays in reach while the list moves under it, whether the page or the column is scrolling. */}
        <div className={`sticky -top-3 z-10 -mx-3 -my-2 shrink-0 bg-bg px-3 py-2 sm:-top-6 sm:-mx-6 sm:px-6 ${admin ? 'lg:static lg:m-0 lg:p-0' : ''}`}>
          <div role="tablist" className="flex gap-1 rounded-xl bg-sunken p-1">
            {tabButton('open', admin ? 'Open' : 'To do', open.length)}
            {tabButton('done', 'Done', doneTotal)}
          </div>
        </div>

        <div className={`space-y-3 ${admin ? 'lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:overscroll-contain lg:p-1 lg:pb-4' : ''}`}>
          <ErrorNote>{tasks.error && errorText(tasks.error)}</ErrorNote>
          {tasks.data && !list.length && (
            <Empty icon="check" title={tab === 'done' ? 'Nothing finished yet' : admin ? 'No open tasks' : 'You’re all caught up'}>
              {tab === 'open' ? (admin ? 'Post a task and it appears here.' : 'New tasks assigned to you appear here automatically.') : 'Completed tasks are listed here.'}
            </Empty>
          )}

          <ul className="space-y-3">
            {list.map((t) => (
              <TaskCard key={t.id} task={t} admin={admin} meId={meId} nameOf={nameOf}
                saving={saving === t.id} finishing={finishing === t.id}
                onFinish={setFinishing} onDone={setDone} onOpen={setOpenId} onDelete={admin ? deleteTask : undefined} />
            ))}
          </ul>
          {tab === 'done' && done.length < doneTotal && (
            <button type="button" className="btn w-full" disabled={loadingMore} onClick={() => void loadMoreDone()}>
              {loadingMore ? 'Loading…' : `Show more (${doneTotal - done.length} older)`}
            </button>
          )}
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
            {needTeam}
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

/**
 * One task. Memoised, so a change to one card (or typing in the composer) does not redraw the rest
 * of the list; every handler it receives is stable.
 */
const TaskCard = memo(function TaskCard({ task: t, admin, meId, nameOf, saving, finishing, onFinish, onDone, onOpen, onDelete }: {
  task: TaskDto; admin: boolean; meId: string; nameOf: (id: string) => string; saving: boolean; finishing: boolean;
  onFinish: (id: string | null) => void;
  onDone: (task: TaskDto, done: boolean, proof?: { files: File[]; note: string }) => Promise<void>;
  onOpen: (id: string) => void;
  /** Only for whoever hands out the work. */
  onDelete?: (task: TaskDto) => Promise<void>;
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const finished = t.status === 'done';
  // Only the person doing the work says it is done; whoever handed it out can send it back.
  const canFinish = t.assignees.includes(meId);
  const canReopen = canFinish || admin;
  const late = lateness(t);
  return (
    <li className="card relative animate-rise overflow-hidden transition-shadow hover:shadow-lift">
      <span aria-hidden="true" className={`absolute inset-y-0 left-0 w-1 ${finished ? (late ? 'bg-red-500' : 'bg-emerald-500') : SEVERITY[t.priority].bar}`} />
      <div className="space-y-3 p-4 pl-5">
        <div className="flex flex-wrap items-center gap-2">
          <PriorityBadge priority={t.priority} />
          {finished ? (
            <>
              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/12 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300"><Icon name="check" size={12} />Done · {when(t.doneAt ?? t.updatedAt)}</span>
              {late && (
                <span title={t.dueDate ? `Deadline was ${deadlineLabel(t.dueDate)}` : undefined}
                  className="inline-flex items-center gap-1 rounded-md bg-red-600 px-1.5 py-0.5 text-[11px] font-semibold text-white">
                  <Icon name="alert" size={12} />Late · {late}
                </span>
              )}
            </>
          ) : <Deadline task={t} />}
          <span className="ml-auto font-mono text-[11px] text-faint">{t.key}</span>
        </div>
        <div>
          <h2 className={`break-words text-base font-semibold leading-snug ${finished ? 'text-muted' : ''}`}>{t.title}</h2>
          {t.description && t.description !== t.title && <p className="mt-1 whitespace-pre-line break-words text-sm text-muted">{t.description}</p>}
        </div>
        <ImageGrid images={t.images} />
        {t.voiceNotes.map((n) => <AudioPlayer key={n.publicId} src={n.url} duration={n.duration} />)}
        <Placeholders items={t.placeholders} />
        {t.completion && (
          <div className="space-y-2 rounded-xl border border-emerald-500/25 bg-emerald-500/6 p-3">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300"><Icon name="check" size={12} />Finished by {nameOf(t.completion.by)} · {when(t.completion.at)}</p>
            {t.completion.note && <p className="whitespace-pre-line break-words text-sm">{t.completion.note}</p>}
            <ImageGrid images={t.completion.images} />
          </div>
        )}
        {finishing && <FinishPanel task={t} saving={saving} onCancel={() => onFinish(null)} onDone={onDone} />}
        {confirmDelete && onDelete && (
          <div role="alertdialog" aria-label={`Delete ${t.key}`} className="flex animate-rise flex-wrap items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/8 p-3">
            <p className="min-w-40 flex-1 text-[13px]"><b className="font-semibold">Delete this task?</b> <span className="text-muted">It disappears from both dashboards.</span></p>
            <span className="flex gap-2 max-sm:w-full max-sm:[&>*]:flex-1">
              <button type="button" className="btn" disabled={saving} onClick={() => setConfirmDelete(false)}>Cancel</button>
              <button type="button" className="btn border-transparent bg-red-600 text-white hover:bg-red-600 hover:brightness-110" disabled={saving} autoFocus onClick={() => void onDelete(t)}>
                <Icon name="trash" />{saving ? 'Deleting…' : 'Delete'}
              </button>
            </span>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
          <span className="flex min-w-0 items-center gap-2 text-xs text-muted">
            <Avatar size="sm" name={nameOf(admin ? t.assignees[0] ?? t.reporterId : t.reporterId)} />
            <span className="truncate">{admin ? (t.assignees.length ? `For ${t.assignees.map(nameOf).join(', ')}` : 'Unassigned') : `From ${nameOf(t.reporterId)}`} · {when(t.createdAt)}</span>
          </span>
          <span className="ml-auto flex gap-2">
            {onDelete && !confirmDelete && (
              <button type="button" className="btn btn-ghost btn-icon hover:text-red-600" aria-label={`Delete ${t.key}`} title="Delete task" disabled={saving} onClick={() => setConfirmDelete(true)}>
                <Icon name="trash" />
              </button>
            )}
            <button type="button" className="btn btn-ghost" onClick={() => onOpen(t.id)}><Icon name="chat" />{t.commentCount || 'Reply'}</button>
            {finished
              ? canReopen && <button type="button" className="btn" disabled={saving} onClick={() => void onDone(t, false)}>Reopen</button>
              : canFinish
                ? !finishing && <button type="button" className="btn btn-primary" disabled={saving} onClick={() => onFinish(t.id)}><Icon name="check" />Done</button>
                : admin && <span className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-sunken px-3 text-xs font-medium text-muted pointer-coarse:h-11"><span className="size-1.5 animate-pulse rounded-full bg-amber-500" />In progress</span>}
          </span>
        </div>
      </div>
    </li>
  );
});

/** Optional photos and a note for finished work. Its own state, so typing redraws only this panel. */
function FinishPanel({ task, saving, onCancel, onDone }: {
  task: TaskDto; saving: boolean; onCancel: () => void;
  onDone: (task: TaskDto, done: boolean, proof?: { files: File[]; note: string }) => Promise<void>;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const [note, setNote] = useState('');
  const overdue = task.dueDate && new Date(task.dueDate).getTime() < Date.now();
  return (
    <div className="animate-rise space-y-2.5 rounded-xl border border-line bg-sunken/60 p-3">
      <p className="text-[13px] font-semibold">Mark as done</p>
      {overdue && <p className="rounded-lg bg-red-500/10 px-2.5 py-1.5 text-xs font-medium text-red-700 dark:text-red-400">The deadline has passed, so this will be marked as late.</p>}
      <ImagePicker files={files} onChange={setFiles} prompt="Add photos of the finished work (optional)" />
      <textarea className="field min-h-16 resize-y" maxLength={4000} placeholder="Add a note (optional)" aria-label="Note" value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="flex gap-2 max-sm:[&>*]:flex-1 sm:justify-end">
        <button type="button" className="btn" disabled={saving} onClick={onCancel}>Cancel</button>
        <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void onDone(task, true, { files, note })}>
          <Icon name="check" />{saving ? (files.length ? 'Uploading…' : 'Saving…') : 'Mark done'}
        </button>
      </div>
    </div>
  );
}
