import type { QueryClient } from '@tanstack/react-query';
import type { TaskDto } from '@/shared';

export const tasksKey = (projectId: string) => ['tasks', projectId] as const;

const byOrder = (a: TaskDto, b: TaskDto) => a.order - b.order || a.id.localeCompare(b.id);

/** Merges a task from the API or the live stream into the cached project list. */
export function upsertTask(client: QueryClient, task: TaskDto) {
  client.setQueryData<TaskDto[]>(tasksKey(task.projectId), (list) => {
    if (!list) return list;
    const rest = list.filter((t) => t.id !== task.id);
    return task.archived ? rest : [...rest, task].sort(byOrder);
  });
}

export function removeTask(client: QueryClient, projectId: string, taskId: string) {
  client.setQueryData<TaskDto[]>(tasksKey(projectId), (list) => list?.filter((t) => t.id !== taskId));
}
