'use client';
import { DndContext, DragOverlay, MouseSensor, TouchSensor, closestCorners, useDroppable, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import Link from 'next/link';
import { useState } from 'react';
import type { MemberDto, Role, StatusDto, TaskDto } from '@/shared';
import { day, isOverdue } from '@/lib/format';
import { Avatar, PriorityBadge } from './ui';

export interface Viewer { id: string; role: Role }

export const mayMove = (t: TaskDto, me: Viewer) =>
  me.role === 'owner' || me.role === 'admin' || (me.role === 'member' && (t.reporterId === me.id || t.assignees.includes(me.id)));

interface Props {
  statuses: StatusDto[]; tasks: TaskDto[]; members: MemberDto[]; me: Viewer;
  onMove: (task: TaskDto, status: string, beforeId: string | null) => void;
}

function CardBody({ task, members }: { task: TaskDto; members: MemberDto[] }) {
  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-xs text-muted">{task.key}</span>
        <PriorityBadge priority={task.priority} />
      </div>
      <Link href={`/t/${task.id}`} className="block break-words text-sm font-medium hover:underline" draggable={false}>{task.title}</Link>
      {task.labels.length > 0 && <div className="flex flex-wrap gap-1">{task.labels.map((l) => <span key={l} className="rounded bg-sunken px-1.5 text-xs text-muted">{l}</span>)}</div>}
      <div className="flex items-center gap-2 text-xs text-muted">
        {task.images.length > 0 && <span aria-label={`${task.images.length} images`}>🖼 {task.images.length}</span>}
        {task.voiceNote && <span role="img" aria-label="Has voice note">🎙</span>}
        {task.commentCount > 0 && <span aria-label={`${task.commentCount} comments`}>💬 {task.commentCount}</span>}
        {task.dueDate && <span className={isOverdue(task) ? 'font-semibold text-red-700 dark:text-red-400' : ''}>{isOverdue(task) ? '⚠ Overdue ' : 'Due '}{day(task.dueDate)}</span>}
        <span className="ml-auto flex -space-x-1">{task.assignees.map((id) => <Avatar key={id} name={members.find((m) => m.userId === id)?.name ?? '?'} />)}</span>
      </div>
    </>
  );
}

function Card({ task, statuses, members, me, onMove }: Omit<Props, 'tasks'> & { task: TaskDto }) {
  const movable = mayMove(task, me);
  const { setNodeRef, listeners, transform, transition, isDragging } = useSortable({ id: task.id, disabled: { draggable: !movable } });
  return (
    <li ref={setNodeRef} {...listeners} style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`card space-y-2 p-2.5 ${movable ? 'cursor-grab' : ''} ${isDragging ? 'opacity-40' : ''}`}>
      <CardBody task={task} members={members} />
      {movable && (
        // Keyboard and screen-reader alternative to dragging.
        <select className="field py-0.5 text-xs text-muted" aria-label={`Move ${task.key} to`} value={task.status}
          onMouseDown={(e) => e.stopPropagation()} onTouchStart={(e) => e.stopPropagation()}
          onChange={(e) => onMove(task, e.target.value, null)}>
          {statuses.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      )}
    </li>
  );
}

function Column({ status, tasks, ...rest }: Omit<Props, 'tasks'> & { status: StatusDto; tasks: TaskDto[] }) {
  const { setNodeRef, isOver } = useDroppable({ id: status.id });
  // Rendering is capped per column so large boards stay responsive.
  const [limit, setLimit] = useState(60);
  const shown = tasks.slice(0, limit);
  return (
    <section aria-label={status.name} className={`flex w-72 shrink-0 snap-start flex-col rounded-lg bg-sunken p-2 ${isOver ? 'outline-2 outline-accent' : ''}`}>
      <h2 className="mb-2 flex justify-between px-1 text-sm font-semibold">{status.name}<span className="text-muted">{tasks.length}</span></h2>
      <SortableContext items={shown.map((t) => t.id)} strategy={verticalListSortingStrategy}>
        <ul ref={setNodeRef} className="flex min-h-24 flex-1 flex-col gap-2">{shown.map((t) => <Card key={t.id} task={t} {...rest} />)}</ul>
      </SortableContext>
      {tasks.length > limit && <button className="btn mt-2" onClick={() => setLimit(limit + 60)}>Show more</button>}
    </section>
  );
}

export function Board(props: Props) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
  );
  const column = (id: string) => props.tasks.filter((t) => t.status === id);
  const active = props.tasks.find((t) => t.id === activeId);

  function end({ active, over }: DragEndEvent) {
    setActiveId(null);
    const task = props.tasks.find((t) => t.id === active.id);
    if (!task || !over || over.id === task.id) return;
    const target = props.tasks.find((t) => t.id === over.id);
    const status = target ? target.status : String(over.id);
    if (!props.statuses.some((s) => s.id === status)) return;
    let beforeId: string | null = target?.id ?? null;
    if (target && status === task.status) {
      const list = column(status);
      const to = list.indexOf(target);
      // Dragging downwards drops the card after the one it is released on.
      if (list.indexOf(task) < to) beforeId = list[to + 1]?.id ?? null;
    }
    props.onMove(task, status, beforeId);
  }

  return (
    <DndContext id="board" sensors={sensors} collisionDetection={closestCorners} onDragStart={(e) => setActiveId(String(e.active.id))} onDragCancel={() => setActiveId(null)} onDragEnd={end}>
      <div className="flex snap-x gap-3 overflow-x-auto pb-3">{props.statuses.map((s) => <Column key={s.id} {...props} status={s} tasks={column(s.id)} />)}</div>
      <DragOverlay>{active && <div className="card w-68 space-y-2 p-2.5 shadow-xl"><CardBody task={active} members={props.members} /></div>}</DragOverlay>
    </DndContext>
  );
}
