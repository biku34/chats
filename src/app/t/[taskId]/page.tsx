'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import type { ActivityDto, ProjectDto, Role, TaskDto, UpdateTaskInput } from '@/shared';
import { useToast } from '@/components/providers';
import { Shell } from '@/components/shell';
import { removeTask, upsertTask } from '@/components/task-cache';
import { TaskDetails } from '@/components/task-details';
import { Thread, threadKey } from '@/components/thread';
import { ErrorNote, Loading } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { activityText } from '@/lib/activity';
import { when } from '@/lib/format';
import { useMe, useMembers } from '@/lib/queries';
import { useLiveEvents, useRoom } from '@/lib/realtime';

interface Detail {
  task: TaskDto; project: ProjectDto; role: Role;
  permissions: { edit: boolean; move: boolean; comment: boolean };
}

export default function TaskPage() {
  const { taskId } = useParams<{ taskId: string }>()!;
  const client = useQueryClient();
  const router = useRouter();
  const toast = useToast();
  const me = useMe().data;
  const key = ['task', taskId];
  const detail = useQuery({ queryKey: key, staleTime: 0, queryFn: () => api<Detail>(`/tasks/${taskId}`) });
  const members = useMembers(detail.data?.project.workspaceId).data ?? [];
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
      toast('This task was deleted');
      removeTask(client, detail.data.project.id, id);
      router.replace(`/p/${detail.data.project.id}`);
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
      router.replace(`/p/${d.project.id}`);
    } catch (err) {
      toast(errorText(err));
    }
  }

  const d = detail.data;
  return (
    <Shell workspaceId={d?.project.workspaceId}>
      {detail.error && <ErrorNote>{errorText(detail.error)}</ErrorNote>}
      {!detail.error && (!d || !me) && <Loading />}
      {d && me && !detail.error && (
        <div className="mx-auto max-w-6xl space-y-3">
          <Link href={`/p/${d.project.id}`} className="text-sm text-accent underline">← {d.project.name}</Link>
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <div className="card min-w-0 space-y-4 p-4">
              <TaskDetails task={d.task} project={d.project} members={members} canEdit={d.permissions.edit} canMove={d.permissions.move} save={save} />
              {d.permissions.edit && (
                <div className="flex gap-2 border-t border-line pt-3">
                  {d.task.archived
                    ? <button className="btn" onClick={() => void save({ archived: false })}>Restore</button>
                    : <button className="btn" onClick={() => void retire('archive')}>Archive</button>}
                  <button className="btn btn-danger" onClick={() => void retire('delete')}>Delete</button>
                </div>
              )}
              <details onToggle={(e) => setShowActivity(e.currentTarget.open)} className="border-t border-line pt-3">
                <summary className="cursor-pointer text-sm font-semibold">Activity log</summary>
                {activity.isLoading && <Loading />}
                <ul className="mt-2 space-y-1 text-sm">
                  {activity.data?.map((a) => <li key={a.id}>{a.actorName} {activityText(a)} <span className="text-muted">· {when(a.createdAt)}</span></li>)}
                </ul>
              </details>
            </div>
            <Thread key={taskId} taskId={taskId} workspaceId={d.project.workspaceId} members={members} meId={me.id} isAdmin={d.role === 'owner' || d.role === 'admin'} canComment={d.permissions.comment} />
          </div>
        </div>
      )}
    </Shell>
  );
}
