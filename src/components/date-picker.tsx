'use client';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { day, daysUntil, fromDateInput, toDateInput } from '@/lib/format';
import { Icon } from './icons';
import { Popover } from './ui';

const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const addMonths = (d: Date, n: number) => {
  const last = new Date(d.getFullYear(), d.getMonth() + n + 1, 0).getDate();
  return new Date(d.getFullYear(), d.getMonth() + n, Math.min(d.getDate(), last));
};
const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();
/** Local calendar day as yyyy-mm-dd. */
const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function deadlineLabel(iso: string) {
  const n = daysUntil(iso);
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  if (n === -1) return 'Yesterday';
  return n > 1 && n < 7 ? new Date(iso).toLocaleDateString(undefined, { weekday: 'long' }) : day(iso);
}

export function Calendar({ value, onSelect }: { value: Date | null; onSelect: (d: Date) => void }) {
  const today = new Date();
  const [focus, setFocus] = useState(value ?? today);
  const [direction, setDirection] = useState(0);
  const grid = useRef<HTMLDivElement>(null);
  const moveFocus = useRef(true);
  const first = new Date(focus.getFullYear(), focus.getMonth(), 1);
  const start = addDays(first, -((first.getDay() + 6) % 7));
  const days = Array.from({ length: 42 }, (_, i) => addDays(start, i));

  useEffect(() => {
    if (moveFocus.current) grid.current?.querySelector<HTMLButtonElement>('[tabindex="0"]')?.focus({ preventScroll: true });
    moveFocus.current = false;
  }, [focus]);

  const go = (next: Date, keyboard = false) => {
    setDirection(Math.sign(next.getMonth() - focus.getMonth() + 12 * (next.getFullYear() - focus.getFullYear())));
    moveFocus.current = keyboard;
    setFocus(next);
  };
  function onKey(e: KeyboardEvent) {
    const step: Record<string, () => Date> = {
      ArrowLeft: () => addDays(focus, -1), ArrowRight: () => addDays(focus, 1),
      ArrowUp: () => addDays(focus, -7), ArrowDown: () => addDays(focus, 7),
      PageUp: () => addMonths(focus, -1), PageDown: () => addMonths(focus, 1),
    };
    if (!step[e.key]) return;
    e.preventDefault();
    go(step[e.key]!(), true);
  }

  return (
    <div className="w-full select-none">
      <div className="mb-2 flex items-center justify-between">
        <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label="Previous month" onClick={() => go(addMonths(focus, -1))}><Icon name="chevronLeft" /></button>
        <p aria-live="polite" className="text-[13px] font-semibold">{focus.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</p>
        <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label="Next month" onClick={() => go(addMonths(focus, 1))}><Icon name="chevronRight" /></button>
      </div>
      <div className="grid grid-cols-7 text-center text-[10px] font-semibold uppercase text-faint">{WEEKDAYS.map((d) => <span key={d} className="py-1">{d}</span>)}</div>
      <div ref={grid} role="grid" onKeyDown={onKey} key={`${focus.getFullYear()}-${focus.getMonth()}`} className={`grid grid-cols-7 gap-y-0.5 ${direction ? 'animate-rise' : ''}`}>
        {days.map((d) => {
          const outside = d.getMonth() !== focus.getMonth();
          const selected = value && same(d, value);
          const past = key(d) < key(today);
          return (
            <button key={key(d)} type="button" tabIndex={same(d, focus) ? 0 : -1} aria-pressed={Boolean(selected)} data-date={key(d)}
              aria-label={d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
              onClick={() => onSelect(d)}
              className={`relative mx-auto flex size-8 items-center justify-center rounded-lg text-xs tabular-nums active:scale-90 ${
                selected ? 'bg-accent font-semibold text-accent-fg shadow-soft'
                  : `hover:bg-accent/12 hover:text-accent ${outside || past ? 'text-faint' : 'text-fg'} ${same(d, today) ? 'font-bold text-accent ring-1 ring-accent/50 ring-inset' : ''}`}`}>
              {d.getDate()}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Deadline chip that opens a calendar with common shortcuts. Values are ISO strings for the end of the chosen day. */
export function DeadlinePicker({ value, onChange, disabled, done, side, align, required, invalid }: {
  value: string | null; onChange: (iso: string | null) => void; disabled?: boolean; done?: boolean;
  side?: 'top' | 'bottom'; align?: 'left' | 'right';
  /** Every task needs one: there is no way to remove it, and it is marked until chosen. */
  required?: boolean; invalid?: boolean;
}) {
  const overdue = Boolean(value) && !done && new Date(value!).getTime() < Date.now();
  const now = new Date();
  const quick: [string, Date][] = [
    ['Today', now],
    ['Tomorrow', addDays(now, 1)],
    ['This Friday', addDays(now, (5 - now.getDay() + 7) % 7)],
    ['Next week', addDays(now, ((8 - now.getDay()) % 7) || 7)],
    ['In 2 weeks', addDays(now, 14)],
  ];
  return (
    <Popover label="Deadline" disabled={disabled} side={side} align={align} panel="sm:w-[19rem]"
      className={`chip ${value ? (overdue ? 'border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-400' : 'chip-on') : invalid ? 'border-red-500/60 text-red-600 ring-2 ring-red-500/15 dark:text-red-400' : ''}`}
      trigger={<><Icon name="calendar" size={14} />{value ? `${overdue ? 'Overdue · ' : ''}${deadlineLabel(value)}` : required ? <>Deadline<span aria-hidden="true" className="text-red-500">*</span></> : 'Deadline'}</>}>
      {(close) => {
        const pick = (d: Date | null) => { onChange(d ? fromDateInput(key(d)) : null); close(); };
        return (
          <div className="p-1.5">
            <div className="mb-3 flex flex-wrap gap-1.5">
              {quick.map(([label, d]) => <button key={label} type="button" className="chip" onClick={() => pick(d)}>{label}</button>)}
            </div>
            <Calendar value={value ? new Date(`${toDateInput(value)}T00:00:00`) : null} onSelect={pick} />
            {value && !required && <button type="button" className="menu-item mt-2 justify-center text-muted" onClick={() => pick(null)}>Remove deadline</button>}
          </div>
        );
      }}
    </Popover>
  );
}
