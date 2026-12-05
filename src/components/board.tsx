'use client';
import { DndContext, DragOverlay, MouseSensor, TouchSensor, closestCorners, useDroppable, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useState } from 'react';
import type { MemberDto, Role, StatusDto, TaskDto } from '@/shared';
import { Icon } from './icons';
import { Deadline } from './ticket-stream';
import { Avatar, PriorityBadge, StatusIcon, StatusSelect } from './ui';

export interface Viewer { id: string; role: Role }

export const mayMove = (t: TaskDto, me: Viewer) =>
  me.role === 'owner' || me.role === 'admin' || (me.role === 'member' && (t.reporterId === me.id || t.assignees.includes(me.id)));

interface Props {
  statuses: StatusDto[]; tasks: TaskDto[]; members: MemberDto[]; me: Viewer;
  onMove: (task: TaskDto, status: string, beforeId: string | null) => void;
  onOpen: (id: string) => void;
}

function CardBody({ task, members, onOpen }: { task: TaskDto; members: MemberDto[]; onOpen?: (id: string) => void }) {
  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[11px] font-semibold text-muted">{task.key}</span>
        <PriorityBadge priority={task.priority} />
      </div>
      <button type="button" className="block w-full break-words text-left text-[13px] font-semibold leading-snug hover:text-accent" onClick={() => onOpen?.(task.id)}>{task.title}</button>
      {task.labels.length > 0 && <div className="flex flex-wrap gap-1">{task.labels.map((l) => <span key={l} className="rounded-md bg-sunken px-1.5 py-0.5 text-[11px] text-muted">{l}</span>)}</div>}
      <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted">
        <Deadline task={task} />
        {task.images.length + task.placeholders.length > 0 && <span aria-label="Attachments" className="inline-flex items-center gap-1"><Icon name="image" size={12} />{task.images.length + task.placeholders.length}</span>}
        {task.voiceNote && <Icon name="mic" size={12} />}
        {task.commentCount > 0 && <span aria-label={`${task.commentCount} replies`} className="inline-flex items-center gap-1"><Icon name="chat" size={12} />{task.commentCount}</span>}
        <span className="ml-auto flex -space-x-1.5">{task.assignees.map((id) => <Avatar key={id} size="sm" name={members.find((m) => m.userId === id)?.name ?? '?'} />)}</span>
      </div>
    </>
  );
}

function Card({ task, statuses, members, me, onMove, onOpen }: Omit<Props, 'tasks'> & { task: TaskDto }) {
  const movable = mayMove(task, me);
  const { setNodeRef, listeners, transform, transition, isDragging } = useSortable({ id: task.id, disabled: { draggable: !movable } });
  const keep = (e: { stopPropagation: () => void }) => e.stopPropagation();
  return (
    <li ref={setNodeRef} {...listeners} style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`card space-y-2.5 bg-raised p-3 hover:border-accent/40 hover:shadow-lift ${movable ? 'cursor-grab active:cursor-grabbing' : ''} ${isDragging ? 'opacity-40' : ''}`}>
      <CardBody task={task} members={members} onOpen={onOpen} />
      {movable && (
        // Keyboard and screen-reader alternative to dragging.
        <div onMouseDown={keep} onTouchStart={keep}><StatusSelect statuses={statuses} value={task.status} label={`Move ${task.key} to`} onChange={(next) => onMove(task, next, null)} /></div>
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
    <section aria-label={status.name} className={`flex w-[min(18rem,82vw)] shrink-0 snap-start flex-col rounded-xl border bg-sunken/60 p-2 transition-colors ${isOver ? 'border-accent bg-accent/8' : 'border-transparent'}`}>
      <h2 className="mb-2 flex items-center gap-2 px-1.5 py-1 text-[13px] font-semibold"><StatusIcon status={status.id} />{status.name}<span className="ml-auto rounded-full bg-raised px-2 text-[11px] tabular-nums text-muted">{tasks.length}</span></h2>
      <SortableContext items={shown.map((t) => t.id)} strategy={verticalListSortingStrategy}>
        <ul ref={setNodeRef} className="flex min-h-24 flex-1 flex-col gap-2">{shown.map((t) => <Card key={t.id} task={t} {...rest} />)}</ul>
      </SortableContext>
      {tasks.length > limit && <button type="button" className="btn mt-2" onClick={() => setLimit(limit + 60)}>Show more</button>}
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
      <div className="flex min-h-[60%] snap-x snap-mandatory gap-3 overflow-x-auto pb-3 sm:snap-none">{props.statuses.map((s) => <Column key={s.id} {...props} status={s} tasks={column(s.id)} />)}</div>
      <DragOverlay>{active && <div className="card w-[17rem] rotate-2 space-y-2.5 bg-raised p-3 shadow-lift"><CardBody task={active} members={props.members} /></div>}</DragOverlay>
    </DndContext>
  );
}
