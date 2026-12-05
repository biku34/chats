'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import type { ActivityDto, ProjectDto, Role, TaskDto, UpdateTaskInput } from '@/shared';
import { activityText } from '@/lib/activity';
import { api, errorText } from '@/lib/api';
import { when } from '@/lib/format';
import { useMe, useMembers } from '@/lib/queries';
import { useLiveEvents, useRoom } from '@/lib/realtime';
import { Icon } from './icons';
import { useToast } from './providers';
import { removeTask, upsertTask } from './task-cache';
import { TaskDetails } from './task-details';
import { Thread, threadKey } from './thread';
import { Avatar, ErrorNote, Loading } from './ui';

export interface Detail {
  task: TaskDto; project: ProjectDto; role: Role;
  permissions: { edit: boolean; move: boolean; comment: boolean };
}

export const useTicket = (taskId: string) =>
  useQuery({ queryKey: ['task', taskId], staleTime: 0, queryFn: () => api<Detail>(`/tasks/${taskId}`) });

/** A ticket with its conversation. Used in the side panel and on the ticket's own page. */
export function TicketView({ taskId, onClose, onGone, split }: {
  taskId: string; onClose?: () => void; onGone: (projectId: string) => void; split?: boolean;
}) {
  const client = useQueryClient();
  const toast = useToast();
  const me = useMe().data;
  const key = ['task', taskId];
  const detail = useTicket(taskId);
  const members = useMembers(detail.data?.project.workspaceId).data ?? [];
  const [tab, setTab] = useState<'chat' | 'details'>('chat');
  const [showActivity, setShowActivity] = useState(false);
  const activity = useQuery({
    queryKey: ['activity', taskId],
    enabled: showActivity,
    queryFn: () => api<{ activity: ActivityDto[] }>(`/tasks/${taskId}/activity`).then((r) => r.activity),
  });

  const refetch = () => {
    void client.invalidateQueries({ queryKey: key });
    void client.invalidateQueries({ queryKey: ['activity', taskId] });
  };
  useRoom('task', taskId, () => { refetch(); void client.invalidateQueries({ queryKey: threadKey(taskId) }); });
  useLiveEvents({
    // Permissions can change with the task (for example on reassignment), so re-read it.
    'task:updated': (t: TaskDto) => t.id === taskId && refetch(),
    'task:deleted': ({ id }: { id: string }) => {
      if (id !== taskId || !detail.data) return;
      toast('This ticket was deleted');
      removeTask(client, detail.data.project.id, id);
      onGone(detail.data.project.id);
    },
  });

  async function save(patch: UpdateTaskInput) {
    const previous = client.getQueryData<Detail>(key);
    if (!previous) return false;
    try {
      const { task } = await api<{ task: TaskDto }>(`/tasks/${taskId}`, { method: 'PATCH', body: patch });
      client.setQueryData<Detail>(key, { ...previous, task });
      upsertTask(client, task);
      refetch();
      return true;
    } catch (err) {
      toast(errorText(err));
      return false;
    }
  }

  async function retire(action: 'archive' | 'delete') {
    const d = detail.data!;
    if (!confirm(action === 'delete' ? `Delete ${d.task.key}? It is permanently removed after 30 days.` : `Archive ${d.task.key}?`)) return;
    try {
      if (action === 'delete') await api(`/tasks/${taskId}`, { method: 'DELETE' });
      else await api(`/tasks/${taskId}`, { method: 'PATCH', body: { archived: true } });
      removeTask(client, d.project.id, taskId);
      onGone(d.project.id);
    } catch (err) {
      toast(errorText(err));
    }
  }

  const copyLink = () =>
    navigator.clipboard.writeText(`${window.location.origin}/t/${taskId}`).then(() => toast('Ticket link copied'), () => toast('Could not copy the link'));

  const d = detail.data;
  const tabButton = (id: typeof tab, label: string) => (
    <button type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
      className={`h-8 flex-1 rounded-md text-xs font-semibold ${tab === id ? 'bg-raised shadow-soft' : 'text-muted'}`}>{label}</button>
  );

  return (
    <section aria-label="Ticket" className="flex h-full min-h-0 flex-col bg-panel">
      <header className="shrink-0 border-b border-line px-3 py-2">
        <div className="flex items-center gap-1">
          {onClose && <button type="button" className="btn btn-ghost btn-icon" aria-label="Close ticket" onClick={onClose}><Icon name="x" size={18} /></button>}
          <div className="min-w-0 flex-1 px-1">
            <p className="font-mono text-[11px] font-semibold text-muted">{d?.task.key}</p>
            <h2 className="truncate text-sm font-semibold">{d?.task.title}</h2>
          </div>
          {d && <button type="button" className="btn btn-ghost btn-icon" aria-label="Copy ticket link" onClick={() => void copyLink()}><Icon name="link" /></button>}
          {d && onClose && <Link className="btn btn-ghost btn-icon" aria-label="Open ticket page" href={`/t/${taskId}`}><Icon name="external" /></Link>}
        </div>
        <div role="tablist" className={`mt-2 flex gap-0.5 rounded-lg bg-sunken p-0.5 ${split ? 'lg:hidden' : ''}`}>
          {tabButton('chat', `Conversation${d?.task.commentCount ? ` · ${d.task.commentCount}` : ''}`)}
          {tabButton('details', 'Details')}
        </div>
      </header>
      <div className="px-3 pt-2"><ErrorNote>{detail.error && errorText(detail.error)}</ErrorNote></div>
      {!detail.error && (!d || !me) && <Loading />}
      {d && me && !detail.error && (
        <div className={`min-h-0 flex-1 ${split ? 'lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]' : ''}`}>
          <div className={`h-full min-h-0 overflow-y-auto p-4 ${split ? 'lg:block lg:border-r lg:border-line' : ''} ${tab === 'details' ? 'animate-fade' : 'hidden'}`}>
            <div className="mx-auto max-w-2xl space-y-5">
              <TaskDetails task={d.task} project={d.project} members={members} canEdit={d.permissions.edit} canMove={d.permissions.move} save={save} />
              <details onToggle={(e) => setShowActivity(e.currentTarget.open)} className="border-t border-line pt-4">
                <summary className="text-xs font-semibold text-muted">Activity log</summary>
                {activity.isLoading && <Loading />}
                <ul className="mt-3 space-y-2.5 border-l border-line pl-3">
                  {activity.data?.map((a) => (
                    <li key={a.id} className="flex items-start gap-2 text-xs"><Avatar name={a.actorName} size="sm" /><span><b className="font-semibold">{a.actorName}</b> {activityText(a)}<span className="block text-muted">{when(a.createdAt)}</span></span></li>
                  ))}
                </ul>
              </details>
              {d.permissions.edit && (
                <div className="flex gap-2 border-t border-line pt-4">
                  {d.task.archived
                    ? <button type="button" className="btn" onClick={() => void save({ archived: false })}><Icon name="archive" />Restore</button>
                    : <button type="button" className="btn" onClick={() => void retire('archive')}><Icon name="archive" />Archive</button>}
                  <button type="button" className="btn btn-danger" onClick={() => void retire('delete')}><Icon name="trash" />Delete</button>
                </div>
              )}
            </div>
          </div>
          <div className={`h-full min-h-0 ${split ? 'lg:block' : ''} ${tab === 'chat' ? '' : 'hidden'}`}>
            <Thread key={taskId} taskId={taskId} workspaceId={d.project.workspaceId} members={members} meId={me.id} isAdmin={d.role === 'owner' || d.role === 'admin'} canComment={d.permissions.comment} />
          </div>
        </div>
      )}
    </section>
  );
}
