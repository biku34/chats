'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { TaskDto } from '@/shared';
import { Board } from '@/components/board';
import { CreateTaskModal } from '@/components/create-task';
import { applyFilters, FilterBar, NO_FILTERS } from '@/components/filters';
import { ListView } from '@/components/list-view';
import { useToast } from '@/components/providers';
import { Shell } from '@/components/shell';
import { removeTask, tasksKey, upsertTask } from '@/components/task-cache';
import { ErrorNote, Loading } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { useMe, useMembers, useProject } from '@/lib/queries';
import { useLiveEvents, useRoom } from '@/lib/realtime';

export default function ProjectPage() {
  const { projectId } = useParams<{ projectId: string }>()!;
  const client = useQueryClient();
  const toast = useToast();
  const me = useMe().data;
  const project = useProject(projectId);
  const members = useMembers(project.data?.project.workspaceId).data ?? [];
  const tasks = useQuery({
    queryKey: tasksKey(projectId),
    queryFn: () => api<{ tasks: TaskDto[] }>(`/projects/${projectId}/tasks?limit=1000`).then((r) => r.tasks),
  });
  const [view, setView] = useState<'board' | 'list'>('board');
  const [filters, setFilters] = useState(NO_FILTERS);
  const [creating, setCreating] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const role = project.data?.role;
  const canCreate = Boolean(role && role !== 'viewer' && !project.data?.project.archived);

  useEffect(() => setView(localStorage.getItem('view') === 'list' ? 'list' : 'board'), []);
  const choose = (next: 'board' | 'list') => { localStorage.setItem('view', next); setView(next); };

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
      const typing = (e.target as HTMLElement).closest('input, textarea, select, [contenteditable], dialog');
      if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'c' && canCreate) { e.preventDefault(); setCreating(true); }
      if (e.key === '/') { e.preventDefault(); search.current?.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canCreate]);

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

  const visible = useMemo(() => applyFilters(tasks.data ?? [], filters), [tasks.data, filters]);
  const labels = useMemo(() => [...new Set((tasks.data ?? []).flatMap((t) => t.labels))].sort(), [tasks.data]);
  const p = project.data?.project;
  const failed = project.error ?? tasks.error;

  return (
    <Shell workspaceId={p?.workspaceId}>
      {failed && <ErrorNote>{errorText(failed)}</ErrorNote>}
      {!failed && (!p || !tasks.data || !me) && <Loading />}
      {p && tasks.data && me && role && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="mr-auto text-xl font-semibold"><span className="mr-2 font-mono text-sm text-muted">{p.key}</span>{p.name}</h1>
            <div role="group" aria-label="View" className="flex gap-1">
              <button className={`btn ${view === 'board' ? 'btn-primary' : ''}`} aria-pressed={view === 'board'} onClick={() => choose('board')}>Board</button>
              <button className={`btn ${view === 'list' ? 'btn-primary' : ''}`} aria-pressed={view === 'list'} onClick={() => choose('list')}>List</button>
            </div>
            <Link className="btn" href={`/p/${p.id}/dashboard`}>Dashboard</Link>
            {canCreate && <button className="btn btn-primary" onClick={() => setCreating(true)}>New task (C)</button>}
          </div>
          <FilterBar value={filters} onChange={setFilters} statuses={p.statuses} members={members} labels={labels} meId={me.id} searchRef={search} />
          {view === 'board'
            ? <Board statuses={p.statuses} tasks={visible} members={members} me={{ id: me.id, role }} onMove={move} />
            : <ListView tasks={visible} statuses={p.statuses} members={members} />}
          {creating && <CreateTaskModal project={p} onClose={() => setCreating(false)} />}
        </div>
      )}
    </Shell>
  );
}
