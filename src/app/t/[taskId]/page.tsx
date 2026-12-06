'use client';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { Icon } from '@/components/icons';
import { PageTitle, Shell } from '@/components/shell';
import { TicketView, useTicket } from '@/components/ticket-view';
import { ErrorNote, Loading } from '@/components/ui';
import { errorText } from '@/lib/api';

export default function TicketPage() {
  const { taskId } = useParams<{ taskId: string }>()!;
  const router = useRouter();
  const detail = useTicket(taskId);
  const d = detail.data;
  if (!d) {
    return (
      <Shell>
        <div className="mx-auto max-w-md">{detail.error ? <ErrorNote>{errorText(detail.error)}</ErrorNote> : <Loading />}</div>
      </Shell>
    );
  }
  return (
    <Shell fill workspaceId={d.project.workspaceId}
      title={<PageTitle sub="Ticket">{d.project.name}</PageTitle>}
      actions={<Link className="btn" href={`/w/${d.project.workspaceId}`}><Icon name="chevronLeft" /><span className="hidden sm:inline">Dashboard</span></Link>}>
      <div className="safe-bottom min-h-0 flex-1">
        <TicketView split taskId={taskId} onGone={() => router.replace(`/w/${d.project.workspaceId}`)} />
      </div>
    </Shell>
  );
}
