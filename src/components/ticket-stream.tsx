'use client';
import { Fragment, useLayoutEffect, useRef } from 'react';
import type { MemberDto, StatusDto, TaskDto } from '@/shared';
import { dayHeading, isOverdue, time } from '@/lib/format';
import { AudioPlayer } from './audio';
import { mayMove, type Viewer } from './board';
import { deadlineLabel } from './date-picker';
import { Icon } from './icons';
import { ImageGrid, Placeholders } from './images';
import { Avatar, Empty, PriorityBadge, SEVERITY, StatusSelect } from './ui';

export function Deadline({ task }: { task: TaskDto }) {
  if (!task.dueDate) return null;
  const late = isOverdue(task);
  return (
    <span className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${late ? 'bg-red-500/10 text-red-600 dark:text-red-400' : 'bg-sunken text-muted'}`}>
      <Icon name={late ? 'alert' : 'calendar'} size={12} />{late ? 'Overdue · ' : 'Due '}{deadlineLabel(task.dueDate)}
    </span>
  );
}

function Ticket({ task, statuses, members, me, active, onOpen, onMove }: {
  task: TaskDto; statuses: StatusDto[]; members: MemberDto[]; me: Viewer; active: boolean;
  onOpen: () => void; onMove: (task: TaskDto, status: string) => void;
}) {
  const mine = task.reporterId === me.id;
  const author = members.find((m) => m.userId === task.reporterId)?.name ?? 'Former user';
  return (
    <li className={`flex animate-rise items-end gap-2 ${mine ? 'flex-row-reverse' : ''}`}>
      <Avatar name={author} />
      <div className="min-w-0 max-w-[min(34rem,calc(100%-2.5rem))] flex-1 sm:flex-none sm:basis-[34rem]">
        <p className={`mb-1 px-1 text-[11px] text-muted ${mine ? 'text-right' : ''}`}><b className="font-semibold text-fg">{mine ? 'You' : author}</b> · {time(task.createdAt)}</p>
        <article className={`relative overflow-hidden rounded-2xl border shadow-soft transition duration-200 ease-smooth hover:shadow-lift ${mine ? 'rounded-br-md bg-mine' : 'rounded-bl-md bg-raised'} ${active ? 'border-accent ring-3 ring-accent/15' : 'border-line'}`}>
          <span aria-hidden="true" className={`absolute inset-y-0 left-0 w-[3px] ${SEVERITY[task.priority].bar}`} />
          <button type="button" onClick={onOpen} className="block w-full px-4 pb-2 pt-3 text-left">
            <span className="mb-1.5 flex flex-wrap items-center gap-1.5">
              <span className="font-mono text-[11px] font-semibold text-muted">{task.key}</span>
              <PriorityBadge priority={task.priority} />
              <Deadline task={task} />
              {task.labels.map((l) => <span key={l} className="rounded-md bg-sunken px-1.5 py-0.5 text-[11px] text-muted">{l}</span>)}
            </span>
            <span className={`block break-words text-[15px] font-semibold leading-snug ${task.status === 'done' ? 'text-muted line-through decoration-faint' : ''}`}>{task.title}</span>
            {task.description && <span className="mt-1 line-clamp-3 whitespace-pre-line break-words text-[13px] text-muted">{task.description}</span>}
          </button>
          {(task.images.length > 0 || task.voiceNote || task.placeholders.length > 0) && (
            <div className="space-y-2 px-4 pb-2">
              <ImageGrid images={task.images} />
              {task.voiceNote && <AudioPlayer src={task.voiceNote.url} duration={task.voiceNote.duration} />}
              <Placeholders items={task.placeholders} />
            </div>
          )}
          <footer className="flex flex-wrap items-center gap-2 border-t border-line/70 px-3 py-2">
            <StatusSelect statuses={statuses} value={task.status} label={`Status of ${task.key}`} disabled={!mayMove(task, me)} onChange={(s) => onMove(task, s)} />
            {task.assignees.length > 0 && (
              <span className="flex -space-x-1.5">{task.assignees.map((id) => <Avatar key={id} size="sm" name={members.find((m) => m.userId === id)?.name ?? '?'} />)}</span>
            )}
            <button type="button" className="btn btn-ghost btn-sm ml-auto" onClick={onOpen}>
              <Icon name="chat" size={14} />{task.commentCount ? `${task.commentCount} repl${task.commentCount === 1 ? 'y' : 'ies'}` : 'Reply'}
            </button>
          </footer>
        </article>
      </div>
    </li>
  );
}

/** Tickets in the order they were raised, newest at the bottom, like a conversation. */
export function TicketStream({ tasks, statuses, members, me, activeId, emptyHint, onOpen, onMove }: {
  tasks: TaskDto[]; statuses: StatusDto[]; members: MemberDto[]; me: Viewer; activeId: string | null; emptyHint: string;
  onOpen: (id: string) => void; onMove: (task: TaskDto, status: string) => void;
}) {
  const ordered = [...tasks].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const lastId = ordered.at(-1)?.id;
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const mine = ordered.at(-1)?.reporterId === me.id;
    if (stick.current || mine) el.scrollTop = el.scrollHeight;
  }, [lastId]);

  return (
    <div ref={scroller} onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120; }}
      className="backdrop-dots flex-1 overflow-y-auto overscroll-contain px-3 sm:px-6">
      <div className="mx-auto flex min-h-full max-w-3xl flex-col justify-end py-4">
        {!ordered.length && <div className="my-auto"><Empty icon="chat" title="No tickets yet">{emptyHint}</Empty></div>}
        <ol className="space-y-4">
          {ordered.map((t, i) => (
            <Fragment key={t.id}>
              {dayHeading(t.createdAt) !== (ordered[i - 1] && dayHeading(ordered[i - 1]!.createdAt)) && (
                <li className="flex justify-center"><span className="rounded-full border border-line bg-raised px-3 py-1 text-[11px] font-semibold text-muted shadow-soft">{dayHeading(t.createdAt)}</span></li>
              )}
              <Ticket task={t} statuses={statuses} members={members} me={me} active={t.id === activeId} onOpen={() => onOpen(t.id)} onMove={onMove} />
            </Fragment>
          ))}
        </ol>
      </div>
    </div>
  );
}
