'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import type { TaskDto } from '@/shared';
import { Board } from '@/components/board';
import { applyFilters, FilterBar, NO_FILTERS } from '@/components/filters';
import { Icon } from '@/components/icons';
import { ListView } from '@/components/list-view';
import { useToast } from '@/components/providers';
import { PageTitle, Shell } from '@/components/shell';
import { removeTask, tasksKey, upsertTask } from '@/components/task-cache';
import { CreateTaskModal, TicketComposer, type ComposerHandle } from '@/components/ticket-composer';
import { TicketStream } from '@/components/ticket-stream';
import { TicketView } from '@/components/ticket-view';
import { ErrorNote, Loading } from '@/components/ui';
import { ViewTabs, type View } from '@/components/view-tabs';
import { api, errorText } from '@/lib/api';
import { useMe, useMembers, useProject } from '@/lib/queries';
import { useLiveEvents, useRoom } from '@/lib/realtime';

export default function ProjectPage() {
  return <Suspense fallback={<Loading />}><Tracker /></Suspense>;
}

const isView = (v: string | null): v is View => v === 'chat' || v === 'board' || v === 'list';

function Tracker() {
  const { projectId } = useParams<{ projectId: string }>()!;
  const search = useSearchParams()!;
  const router = useRouter();
  const client = useQueryClient();
  const toast = useToast();
  const me = useMe().data;
  const project = useProject(projectId);
  const members = useMembers(project.data?.project.workspaceId).data ?? [];
  const tasks = useQuery({
    queryKey: tasksKey(projectId),
    queryFn: () => api<{ tasks: TaskDto[] }>(`/projects/${projectId}/tasks?limit=1000`).then((r) => r.tasks),
  });
  const requested = search.get('view');
  const view: View = isView(requested) ? requested : 'chat';
  const withId = search.get('with');
  const openId = search.get('ticket');
  const person = members.find((m) => m.userId === withId);
  const [filters, setFilters] = useState(NO_FILTERS);
  const [creating, setCreating] = useState(false);
  const searchBox = useRef<HTMLInputElement>(null);
  const composer = useRef<ComposerHandle>(null);
  const role = project.data?.role;
  const canCreate = Boolean(role && role !== 'viewer' && !project.data?.project.archived);

  /** View, conversation and open ticket live in the address, so every screen has a shareable link. */
  function go(changes: Record<string, string | null>) {
    const next = new URLSearchParams(search.toString());
    for (const [k, v] of Object.entries(changes)) v ? next.set(k, v) : next.delete(k);
    const query = next.toString();
    router.replace(`/p/${projectId}${query ? `?${query}` : ''}`, { scroll: false });
  }

  useRoom('project', projectId, () => void client.invalidateQueries({ queryKey: tasksKey(projectId) }));
  const merge = (t: TaskDto) => { if (t.projectId === projectId) upsertTask(client, t); };
  useLiveEvents({
    'task:created': merge,
    'task:updated': merge,
    'task:moved': merge,
    'task:deleted': ({ id }: { id: string }) => removeTask(client, projectId, id),
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || document.querySelector(':popover-open, dialog[open]')) return;
      const typing = (e.target as HTMLElement).closest('input, textarea, select, [contenteditable]');
      if (e.key === 'Escape' && openId && !typing) return go({ ticket: null });
      if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'c' && canCreate) { e.preventDefault(); view === 'chat' ? composer.current?.focus() : setCreating(true); }
      if (e.key === '/' && view !== 'chat') { e.preventDefault(); searchBox.current?.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  /** Moves the card immediately and puts it back if the server refuses. */
  async function move(task: TaskDto, status: string, beforeId: string | null) {
    await client.cancelQueries({ queryKey: tasksKey(projectId) });
    const column = (client.getQueryData<TaskDto[]>(tasksKey(projectId)) ?? []).filter((t) => t.status === status && t.id !== task.id);
    const at = column.findIndex((t) => t.id === beforeId);
    const before = at === -1 ? undefined : column[at];
    const after = at === -1 ? column.at(-1) : column[at - 1];
    const order = before ? (after ? (after.order + before.order) / 2 : before.order - 1024) : (after?.order ?? 0) + 1024;
    upsertTask(client, { ...task, status, order });
    try {
      const result = await api<{ task: TaskDto }>(`/tasks/${task.id}/move`, { method: 'PATCH', body: { status, beforeId } });
      upsertTask(client, result.task);
    } catch (err) {
      upsertTask(client, task);
      toast(`Could not move ${task.key}: ${errorText(err)}`);
    }
  }

  const scoped = useMemo(() => {
    const all = tasks.data ?? [];
    if (!withId || !me) return all;
    // A direct conversation: tickets either person raised for the other, plus anything assigned to them.
    return all.filter((t) => t.assignees.includes(withId) || (t.reporterId === withId && t.assignees.includes(me.id)));
  }, [tasks.data, withId, me]);
  const visible = useMemo(() => applyFilters(scoped, filters), [scoped, filters]);
  const labels = useMemo(() => [...new Set(scoped.flatMap((t) => t.labels))].sort(), [scoped]);
  const assign = useMemo(() => (withId ? [withId] : undefined), [withId]);
  const p = project.data?.project;
  const failed = project.error ?? tasks.error;
  const open = scoped.filter((t) => t.status !== 'done').length;

  return (
    <Shell fill workspaceId={p?.workspaceId} projectId={projectId} person={withId}
      title={p && <PageTitle sub={person ? `Tickets with ${person.name} · visible to the team` : `${open} open · ${members.length} ${members.length === 1 ? 'person' : 'people'}`}>{person ? person.name : p.name}</PageTitle>}
      tabs={<ViewTabs projectId={projectId} view={view} onView={(v) => go({ view: v === 'chat' ? null : v })} />}
      actions={canCreate && view !== 'chat' && <button type="button" className="btn btn-primary" aria-label="New ticket" onClick={() => setCreating(true)}><Icon name="plus" /><span className="hidden sm:inline">New ticket</span></button>}>
      {failed && <div className="p-4"><ErrorNote>{errorText(failed)}</ErrorNote></div>}
      {!failed && (!p || !tasks.data || !me) && <Loading />}
      {p && tasks.data && me && role && (
        <div className="flex min-h-0 flex-1">
          <div className="flex min-w-0 flex-1 flex-col">
            {view === 'chat' ? (
              <>
                <TicketStream tasks={scoped} statuses={p.statuses} members={members} me={{ id: me.id, role }} activeId={openId}
                  emptyHint={canCreate ? 'Write your first task below. Add a severity, a deadline and notes, and it becomes a ticket.' : 'Tickets will appear here as your team raises them.'}
                  onOpen={(id) => go({ ticket: id })} onMove={(t, s) => void move(t, s, null)} />
                {canCreate && (
                  <div className="safe-bottom shrink-0 px-2.5 pt-1 sm:px-6">
                    <div className="mx-auto max-w-3xl"><TicketComposer ref={composer} project={p} assign={assign} placeholder={person ? `New task for ${person.name}…` : undefined} /></div>
                  </div>
                )}
              </>
            ) : (
              <div className="safe-bottom min-h-0 flex-1 animate-fade space-y-3 overflow-y-auto p-3 sm:p-4">
                <FilterBar value={filters} onChange={setFilters} statuses={p.statuses} members={members} labels={labels} meId={me.id} searchRef={searchBox} />
                {view === 'board'
                  ? <Board statuses={p.statuses} tasks={visible} members={members} me={{ id: me.id, role }} onMove={move} onOpen={(id) => go({ ticket: id })} />
                  : <ListView tasks={visible} statuses={p.statuses} members={members} onOpen={(id) => go({ ticket: id })} />}
              </div>
            )}
          </div>
          {openId && (
            <aside className="safe-bottom safe-top fixed inset-0 z-30 animate-slide bg-panel xl:static xl:z-auto xl:w-[28rem] xl:shrink-0 xl:border-l xl:border-line xl:p-0">
              <TicketView key={openId} taskId={openId} onClose={() => go({ ticket: null })} onGone={() => go({ ticket: null })} />
            </aside>
          )}
          {creating && <CreateTaskModal project={p} assign={assign} onClose={() => setCreating(false)} />}
        </div>
      )}
    </Shell>
  );
}
