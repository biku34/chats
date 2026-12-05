'use client';
import { useQuery } from '@tanstack/react-query';
import type { MemberDto, ProjectDto, Role, UserDto, WorkspaceDto } from '@/shared';
import { api } from './api';

export const useMe = () =>
  useQuery({ queryKey: ['me'], queryFn: () => api<{ user: UserDto }>('/me').then((r) => r.user), staleTime: 5 * 60_000 });

export const useWorkspaces = () =>
  useQuery({ queryKey: ['workspaces'], queryFn: () => api<{ workspaces: WorkspaceDto[] }>('/workspaces').then((r) => r.workspaces) });

export const useMembers = (workspaceId: string | undefined) =>
  useQuery({
    queryKey: ['members', workspaceId],
    enabled: Boolean(workspaceId),
    queryFn: () => api<{ members: MemberDto[] }>(`/workspaces/${workspaceId}/members`).then((r) => r.members),
  });

export const useProjects = (workspaceId: string) =>
  useQuery({
    queryKey: ['projects', workspaceId],
    queryFn: () => api<{ projects: ProjectDto[] }>(`/workspaces/${workspaceId}/projects`).then((r) => r.projects),
  });

export const useProject = (projectId: string) =>
  useQuery({ queryKey: ['project', projectId], queryFn: () => api<{ project: ProjectDto; role: Role }>(`/projects/${projectId}`) });

/** False until media storage is configured; attachments are then recorded as placeholders. */
export const useUploadsReady = () =>
  useQuery({ queryKey: ['uploads'], staleTime: 5 * 60_000, queryFn: () => api<{ ready: boolean }>('/uploads/status').then((r) => r.ready) }).data ?? false;
