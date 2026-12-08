'use client';
import { useEffect, useMemo, useState } from 'react';
import { IMAGE_MIME, LIMITS, type MediaDto, type Placeholder } from '@/shared';
import { clock } from '@/lib/format';
import { fullUrl, imageProblem, thumbUrl } from '@/lib/uploads';
import { Icon } from './icons';

export function ImageGrid({ images, onRemove }: { images: MediaDto[]; onRemove?: (publicId: string) => void }) {
  if (!images.length) return null;
  return (
    <ul className="flex flex-wrap gap-2">
      {images.map((img, i) => (
        <li key={img.publicId} className="relative">
          <a href={fullUrl(img.url)} target="_blank" rel="noreferrer">
            <img src={thumbUrl(img.url)} alt={`Attachment ${i + 1}`} className="size-24 rounded-xl border border-line object-cover transition-transform duration-200 hover:scale-[1.03]" />
          </a>
          {onRemove && <button type="button" aria-label={`Remove attachment ${i + 1}`} className="btn btn-icon btn-sm absolute right-1 top-1" onClick={() => onRemove(img.publicId)}><Icon name="x" size={12} /></button>}
        </li>
      ))}
    </ul>
  );
}

export function ImagePicker({ files, onChange, prompt }: { files: File[]; onChange: (next: File[]) => void; prompt?: string }) {
  const [problem, setProblem] = useState('');
  const previews = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews]);

  function add(list: Iterable<File>) {
    const incoming = [...list];
    const bad = incoming.map(imageProblem).find(Boolean);
    const next = [...files, ...incoming.filter((f) => !imageProblem(f))];
    setProblem(bad ?? (next.length > LIMITS.images ? `Up to ${LIMITS.images} images per task` : ''));
    onChange(next.slice(0, LIMITS.images));
  }

  return (
    <div className="space-y-2">
      <label onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); add(e.dataTransfer.files); }}
        className="block cursor-pointer rounded-xl border border-dashed border-line px-3 py-4 text-center text-[13px] text-muted focus-within:outline-2 hover:border-accent/60 hover:bg-sunken">
        {prompt ?? `Drop images here or browse (max ${LIMITS.images})`}
        <input type="file" multiple accept={IMAGE_MIME.join(',')} className="sr-only" onChange={(e) => { add(e.target.files ?? []); e.target.value = ''; }} />
      </label>
      {files.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {files.map((f, i) => (
            <li key={previews[i]} className="relative">
              <img src={previews[i]} alt={f.name} className="size-20 rounded-xl border border-line object-cover" />
              <button type="button" aria-label={`Remove ${f.name}`} className="absolute -right-1.5 -top-1.5 flex size-6 items-center justify-center rounded-full border border-line bg-raised shadow-soft" onClick={() => onChange(files.filter((_, j) => j !== i))}><Icon name="x" size={12} /></button>
            </li>
          ))}
        </ul>
      )}
      {problem && <p role="alert" className="text-xs text-red-700 dark:text-red-400">{problem}</p>}
    </div>
  );
}

/** Attachments noted while media storage was not connected: a name, with no file behind it. */
export function Placeholders({ items, onRemove }: { items: Placeholder[]; onRemove?: (index: number) => void }) {
  if (!items.length) return null;
  return (
    <ul className="flex flex-wrap gap-2">
      {items.map((p, i) => (
        <li key={`${p.kind}-${p.name}-${i}`} title="Placeholder: the file was not stored" className="flex max-w-full items-center gap-2.5 rounded-xl border border-dashed border-line bg-sunken/60 py-2 pl-2.5 pr-3">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-raised text-muted"><Icon name={p.kind === 'image' ? 'image' : 'mic'} /></span>
          <span className="min-w-0">
            <span className="block max-w-44 truncate text-xs font-semibold">{p.name}{p.duration ? ` · ${clock(p.duration)}` : ''}</span>
            <span className="block text-[11px] text-muted">{p.kind === 'image' ? 'Photo' : 'Audio'} placeholder</span>
          </span>
          {onRemove && <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label={`Remove ${p.name}`} onClick={() => onRemove(i)}><Icon name="x" size={12} /></button>}
        </li>
      ))}
    </ul>
  );
}
