'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams, useRouter } from 'next/navigation';
import { Shell } from '@/components/shell';
import { ErrorNote, Loading } from '@/components/ui';
import { api, errorText } from '@/lib/api';

export default function InvitePage() {
  const { token } = useParams<{ token: string }>()!;
  const router = useRouter();
  const client = useQueryClient();
  const invite = useQuery({
    queryKey: ['invite', token],
    queryFn: () => api<{ invite: { workspaceName: string; email: string; role: string } }>(`/invites/${encodeURIComponent(token)}`),
  });
  const accept = useMutation({
    mutationFn: () => api<{ workspaceId: string }>(`/invites/${encodeURIComponent(token)}/accept`, { method: 'POST' }),
    onSuccess: async ({ workspaceId }) => {
      await client.invalidateQueries({ queryKey: ['workspaces'] });
      router.replace(`/w/${workspaceId}`);
    },
  });
  const info = invite.data?.invite;
  const failed = invite.error ?? accept.error;
  return (
    <Shell>
      <div className="card mx-auto max-w-md space-y-3 p-4">
        {invite.isLoading && <Loading />}
        <ErrorNote>{failed && errorText(failed)}</ErrorNote>
        {info && (
          <>
            <h1 className="font-semibold">Join {info.workspaceName}</h1>
            <p className="text-sm text-muted">Invitation for {info.email} as {info.role}.</p>
            <button className="btn btn-primary" disabled={accept.isPending} onClick={() => accept.mutate()}>Accept invitation</button>
          </>
        )}
      </div>
    </Shell>
  );
}
