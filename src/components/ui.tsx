'use client';
import { useEffect, useRef, type ReactNode } from 'react';
import { PRIORITY_LABELS, type MemberDto, type Priority } from '@/shared';
import { initials } from '@/lib/format';

export const PRIORITY_STYLE: Record<Priority, { icon: string; className: string }> = {
  critical: { icon: '⏫', className: 'text-red-700 bg-red-500/10 dark:text-red-300' },
  high: { icon: '▲', className: 'text-orange-800 bg-orange-500/10 dark:text-orange-300' },
  medium: { icon: '■', className: 'text-blue-700 bg-blue-500/10 dark:text-blue-300' },
  low: { icon: '▼', className: 'text-slate-600 bg-slate-500/10 dark:text-slate-300' },
};

export function PriorityBadge({ priority }: { priority: Priority }) {
  const style = PRIORITY_STYLE[priority];
  return (
    <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium ${style.className}`}>
      <span aria-hidden="true">{style.icon}</span>
      {PRIORITY_LABELS[priority]}
    </span>
  );
}

export function Avatar({ name }: { name: string }) {
  return (
    <span title={name} aria-label={name} role="img" className="inline-flex size-6 shrink-0 items-center justify-center rounded-full border border-line bg-sunken text-[10px] font-semibold">
      {initials(name)}
    </span>
  );
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      className="card m-auto max-h-[92vh] w-[min(40rem,calc(100vw-1rem))] overflow-y-auto p-0 text-fg backdrop:bg-black/50"
    >
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <h2 className="font-semibold">{title}</h2>
        <button type="button" className="btn px-2" onClick={onClose} aria-label="Close">✕</button>
      </div>
      <div className="p-4">{children}</div>
    </dialog>
  );
}

export function ErrorNote({ children }: { children: ReactNode }) {
  if (!children) return null;
  return <p role="alert" className="rounded-md border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-800 dark:text-red-300">{children}</p>;
}

export const Loading = () => <p className="p-6 text-sm text-muted">Loading…</p>;

export function MemberPicker({ members, value, onChange, disabled }: {
  members: MemberDto[]; value: string[]; onChange: (next: string[]) => void; disabled?: boolean;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {members.map((m) => {
        const on = value.includes(m.userId);
        return (
          <button key={m.userId} type="button" disabled={disabled} aria-pressed={on}
            onClick={() => onChange(on ? value.filter((id) => id !== m.userId) : [...value, m.userId])}
            className={`btn px-2 py-1 text-xs ${on ? 'btn-primary' : ''}`}>
            {on ? '✓ ' : ''}{m.name}
          </button>
        );
      })}
    </div>
  );
}
