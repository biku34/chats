'use client';
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { PRIORITIES, PRIORITY_LABELS, type MemberDto, type Priority, type StatusDto } from '@/shared';
import { initials } from '@/lib/format';
import { Icon } from './icons';

export const SEVERITY: Record<Priority, { level: number; text: string; soft: string; bar: string }> = {
  critical: { level: 4, text: 'text-red-600 dark:text-red-400', soft: 'bg-red-500/10 border-red-500/30', bar: 'bg-red-500' },
  high: { level: 3, text: 'text-orange-600 dark:text-orange-400', soft: 'bg-orange-500/10 border-orange-500/30', bar: 'bg-orange-500' },
  medium: { level: 2, text: 'text-amber-600 dark:text-amber-300', soft: 'bg-amber-500/10 border-amber-500/30', bar: 'bg-amber-400' },
  low: { level: 1, text: 'text-slate-500 dark:text-slate-400', soft: 'bg-slate-500/10 border-slate-500/30', bar: 'bg-slate-400' },
};

export function SeverityIcon({ priority }: { priority: Priority }) {
  const { level, text } = SEVERITY[priority];
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" className={`shrink-0 ${text}`}>
      {[0, 1, 2, 3].map((i) => (
        <rect key={i} x={i * 3.6} y={10 - i * 3} width="2.4" height={4 + i * 3} rx="1" fill="currentColor" opacity={i < level ? 1 : 0.22} />
      ))}
    </svg>
  );
}

export function PriorityBadge({ priority }: { priority: Priority }) {
  const style = SEVERITY[priority];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-md border px-1.5 py-0.5 text-[11px] font-semibold ${style.soft} ${style.text}`}>
      <SeverityIcon priority={priority} />
      {PRIORITY_LABELS[priority]}
    </span>
  );
}

export function SeveritySelect({ value, onChange, disabled }: { value: Priority; onChange: (p: Priority) => void; disabled?: boolean }) {
  return (
    <div role="radiogroup" aria-label="Priority" className="inline-flex flex-wrap gap-0.5 rounded-lg bg-sunken p-0.5">
      {PRIORITIES.map((p) => (
        <button key={p} type="button" role="radio" aria-checked={value === p} disabled={disabled} onClick={() => onChange(p)}
          className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium disabled:cursor-default ${value === p ? `bg-raised shadow-soft ${SEVERITY[p].text}` : 'text-muted hover:text-fg'}`}>
          <SeverityIcon priority={p} />{PRIORITY_LABELS[p]}
        </button>
      ))}
    </div>
  );
}

const STATUS_TONE: Record<string, [string, number]> = {
  backlog: ['text-faint', 0], todo: ['text-muted', 0], in_progress: ['text-amber-500', 0.5], in_review: ['text-sky-500', 0.75], done: ['text-emerald-500', 1],
};

export function StatusIcon({ status }: { status: string }) {
  const [tone, fill] = STATUS_TONE[status] ?? ['text-muted', 0];
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" className={`shrink-0 ${tone}`}>
      <circle cx="7" cy="7" r="5.75" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray={status === 'backlog' ? '2.2 2' : undefined} />
      {fill === 1 ? <><circle cx="7" cy="7" r="5.75" fill="currentColor" /><path d="M4.4 7.2 6.2 9l3.4-3.8" fill="none" stroke="var(--panel)" strokeWidth="1.6" strokeLinecap="round" /></>
        : fill > 0 ? <circle cx="7" cy="7" r="1.8" fill="none" stroke="currentColor" strokeWidth="3.6" strokeDasharray={`${fill * 11.31} 11.31`} transform="rotate(-90 7 7)" /> : null}
    </svg>
  );
}

export function StatusSelect({ statuses, value, onChange, disabled, label = 'Status' }: {
  statuses: StatusDto[]; value: string; onChange: (id: string) => void; disabled?: boolean; label?: string;
}) {
  return (
    <span className="chip relative pr-1.5 has-[:disabled]:opacity-70">
      <StatusIcon status={value} />
      <select className="max-w-32 appearance-none bg-transparent pr-3.5 text-xs font-medium focus:outline-none" aria-label={label} disabled={disabled} value={value} onChange={(e) => onChange(e.target.value)}>
        {statuses.map((s) => <option key={s.id} value={s.id} className="bg-raised text-fg">{s.name}</option>)}
      </select>
      <Icon name="chevronDown" size={12} className="pointer-events-none absolute right-2" />
    </span>
  );
}

const TINTS = ['from-indigo-500 to-violet-500', 'from-sky-500 to-blue-600', 'from-emerald-500 to-teal-600', 'from-amber-500 to-orange-600', 'from-rose-500 to-pink-600', 'from-fuchsia-500 to-purple-600'];
const tint = (name: string) => TINTS[[...name].reduce((n, c) => n + c.charCodeAt(0), 0) % TINTS.length];
const SIZES = { sm: 'size-5 text-[9px]', md: 'size-7 text-[10px]', lg: 'size-9 text-xs' };

export function Avatar({ name, size = 'md' }: { name: string; size?: keyof typeof SIZES }) {
  return (
    <span title={name} aria-label={name} role="img" className={`inline-flex shrink-0 items-center justify-center rounded-full bg-linear-to-br font-semibold text-white ring-2 ring-panel ${tint(name)} ${SIZES[size]}`}>
      {initials(name)}
    </span>
  );
}

/**
 * A button with a floating panel. It uses the browser's top layer, so it is never clipped by
 * scrolling containers or dialogs, and closes on outside click or Escape.
 */
export function Popover({ trigger, children, label, className = 'chip', align = 'left', side = 'bottom', disabled, panel = 'w-56' }: {
  trigger: ReactNode; children: (close: () => void) => ReactNode; label: string; className?: string;
  align?: 'left' | 'right'; side?: 'top' | 'bottom'; disabled?: boolean; panel?: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const el = box.current;
      const anchor = button.current?.getBoundingClientRect();
      if (!el || !anchor) return;
      // Phones get a bottom sheet; larger screens anchor to the button and flip when short of room.
      if (window.innerWidth < 640) {
        Object.assign(el.style, {
          left: 'max(8px, env(safe-area-inset-left))', right: 'max(8px, env(safe-area-inset-right))',
          top: 'auto', bottom: 'max(8px, env(safe-area-inset-bottom))', width: 'auto', visibility: 'visible',
        });
        return;
      }
      Object.assign(el.style, { right: 'auto', bottom: 'auto', width: '' });
      const { offsetWidth: w, offsetHeight: h } = el;
      const above = anchor.top - h - 8;
      const below = anchor.bottom + 8;
      const fitsBelow = below + h <= window.innerHeight - 8;
      const top = side === 'top' ? (above >= 8 ? above : below) : fitsBelow || above < 8 ? below : above;
      const left = align === 'right' ? anchor.right - w : anchor.left;
      Object.assign(el.style, {
        left: `${Math.max(8, Math.min(left, window.innerWidth - w - 8))}px`,
        top: `${Math.max(8, Math.min(top, window.innerHeight - h - 8))}px`,
        visibility: 'visible',
      });
    };
    place();
    const watch = new ResizeObserver(place);
    watch.observe(box.current!);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      watch.disconnect();
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, align, side]);

  return (
    <>
      <button ref={button} type="button" popoverTarget={id} className={className} aria-label={label} aria-haspopup="dialog" aria-expanded={open} disabled={disabled}>{trigger}</button>
      <div ref={box} id={id} popover="auto" role="dialog" aria-label={label} style={{ inset: 'auto' }}
        onToggle={(e) => {
          const next = e.newState === 'open';
          if (!next) e.currentTarget.style.visibility = 'hidden';
          setOpen(next);
        }}
        className={`menu fixed m-0 max-h-[80dvh] overflow-y-auto text-fg ${panel}`}>
        {open && children(() => box.current?.hidePopover())}
      </div>
    </>
  );
}

export function MemberPicker({ members, value, onChange, disabled, side }: {
  members: MemberDto[]; value: string[]; onChange: (next: string[]) => void; disabled?: boolean; side?: 'top' | 'bottom';
}) {
  const chosen = members.filter((m) => value.includes(m.userId));
  return (
    <Popover label="Assignees" disabled={disabled} side={side} panel="sm:w-60" className={`chip ${chosen.length ? 'chip-on' : ''}`}
      trigger={chosen.length ? (
        <><span className="flex -space-x-1.5">{chosen.slice(0, 3).map((m) => <Avatar key={m.userId} name={m.name} size="sm" />)}</span>{chosen.length === 1 ? chosen[0]!.name : `${chosen.length} people`}</>
      ) : <><Icon name="user" size={14} />Assign</>}>
      {() => (
        <ul className="max-h-60 overflow-y-auto">
          {members.map((m) => {
            const on = value.includes(m.userId);
            return (
              <li key={m.userId}>
                <button type="button" className="menu-item" aria-pressed={on} onClick={() => onChange(on ? value.filter((id) => id !== m.userId) : [...value, m.userId])}>
                  <Avatar name={m.name} size="sm" /><span className="min-w-0 flex-1 truncate">{m.name}</span>
                  {on && <Icon name="check" size={14} className="text-accent" />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Popover>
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
      className="m-auto max-h-[92dvh] w-[min(36rem,calc(100vw-1rem))] overflow-hidden rounded-2xl border border-line bg-panel p-0 text-fg shadow-lift"
    >
      <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
        <h2 className="text-sm font-semibold">{title}</h2>
        <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={onClose} aria-label="Close"><Icon name="x" /></button>
      </div>
      <div className="max-h-[calc(92dvh-4rem)] overflow-y-auto p-5">{children}</div>
    </dialog>
  );
}

export function ErrorNote({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="flex animate-rise items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-[13px] text-red-700 dark:text-red-300">
      <Icon name="alert" size={15} className="mt-0.5" /><span>{children}</span>
    </p>
  );
}

export const Skeleton = ({ className = 'h-16' }: { className?: string }) => <div className={`animate-pulse rounded-xl bg-sunken ${className}`} />;

export const Loading = () => (
  <div role="status" aria-label="Loading" className="w-full animate-fade space-y-3 p-4">
    <Skeleton className="h-6 w-40" /><Skeleton /><Skeleton /><Skeleton className="h-16 w-2/3" />
  </div>
);

export function Empty({ icon, title, children }: { icon: Parameters<typeof Icon>[0]['name']; title: string; children?: ReactNode }) {
  return (
    <div className="flex animate-rise flex-col items-center gap-2 px-6 py-14 text-center">
      <span className="mb-1 flex size-12 items-center justify-center rounded-2xl border border-line bg-raised text-accent shadow-soft"><Icon name={icon} size={22} /></span>
      <h2 className="text-[15px] font-semibold">{title}</h2>
      {children && <div className="max-w-sm text-[13px] leading-relaxed text-muted">{children}</div>}
    </div>
  );
}
