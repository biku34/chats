'use client';
import { useEffect, useMemo, useState } from 'react';
import { IMAGE_MIME, LIMITS, type MediaDto } from '@/shared';
import { fullUrl, imageProblem, thumbUrl } from '@/lib/uploads';

export function ImageGrid({ images, onRemove }: { images: MediaDto[]; onRemove?: (publicId: string) => void }) {
  if (!images.length) return null;
  return (
    <ul className="flex flex-wrap gap-2">
      {images.map((img, i) => (
        <li key={img.publicId} className="relative">
          <a href={fullUrl(img.url)} target="_blank" rel="noreferrer">
            <img src={thumbUrl(img.url)} alt={`Attachment ${i + 1}`} className="size-24 rounded-md border border-line object-cover" />
          </a>
          {onRemove && <button type="button" aria-label={`Remove attachment ${i + 1}`} className="btn absolute right-1 top-1 px-1.5 py-0 text-xs" onClick={() => onRemove(img.publicId)}>✕</button>}
        </li>
      ))}
    </ul>
  );
}

export function ImagePicker({ files, onChange }: { files: File[]; onChange: (next: File[]) => void }) {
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
        className="block cursor-pointer rounded-md border border-dashed border-line px-3 py-3 text-center text-sm text-muted focus-within:outline-2 hover:bg-sunken">
        Drop images here or browse (max {LIMITS.images}, 10 MB each)
        <input type="file" multiple accept={IMAGE_MIME.join(',')} className="sr-only" onChange={(e) => { add(e.target.files ?? []); e.target.value = ''; }} />
      </label>
      {files.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {files.map((f, i) => (
            <li key={previews[i]} className="relative">
              <img src={previews[i]} alt={f.name} className="size-20 rounded-md border border-line object-cover" />
              <button type="button" aria-label={`Remove ${f.name}`} className="btn absolute right-1 top-1 px-1.5 py-0 text-xs" onClick={() => onChange(files.filter((_, j) => j !== i))}>✕</button>
            </li>
          ))}
        </ul>
      )}
      {problem && <p role="alert" className="text-xs text-red-700 dark:text-red-400">{problem}</p>}
    </div>
  );
}
