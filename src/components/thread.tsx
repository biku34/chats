'use client';
import { useInfiniteQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { IMAGE_MIME, LIMITS, type MemberDto, type MessageDto, type SendMessageInput } from '@/shared';
import { api, errorText } from '@/lib/api';
import { time, when } from '@/lib/format';
import { useUploadsReady } from '@/lib/queries';
import { useLiveEvents } from '@/lib/realtime';
import { imageProblem, upload } from '@/lib/uploads';
import { AudioPlayer, VoiceRecorder, type Recording } from './audio';
import { Icon } from './icons';
import { ImageGrid } from './images';
import { useToast } from './providers';
import { Avatar, ErrorNote, Loading } from './ui';

interface Page { messages: MessageDto[]; nextCursor: string | null }
interface Pending { id: number; label: string; failed: string; send: () => Promise<void> }

export const threadKey = (taskId: string) => ['messages', taskId] as const;

export function Thread({ taskId, workspaceId, members, meId, isAdmin, canComment }: {
  taskId: string; workspaceId: string; members: MemberDto[]; meId: string; isAdmin: boolean; canComment: boolean;
}) {
  const client = useQueryClient();
  const query = useInfiniteQuery({
    queryKey: threadKey(taskId),
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => api<Page>(`/tasks/${taskId}/messages${pageParam ? `?cursor=${pageParam}` : ''}`),
    getNextPageParam: (last) => last.nextCursor,
  });
  // Pages arrive newest first; each page is oldest first.
  const messages = [...(query.data?.pages ?? [])].reverse().flatMap((p) => p.messages);

  function merge(message: MessageDto) {
    if (message.taskId !== taskId) return;
    client.setQueryData<InfiniteData<Page>>(threadKey(taskId), (data) => {
      if (!data) return data;
      const known = data.pages.some((p) => p.messages.some((m) => m.id === message.id));
      return {
        ...data,
        pages: data.pages.map((p, i) => ({
          ...p,
          messages: known ? p.messages.map((m) => (m.id === message.id ? message : m)) : i === 0 ? [...p.messages, message] : p.messages,
        })),
      };
    });
  }
  useLiveEvents({ 'message:new': merge, 'message:update': merge, 'message:delete': merge });

  const [pending, setPending] = useState<Pending[]>([]);
  async function attempt(item: Pending) {
    setPending((list) => [...list.filter((p) => p.id !== item.id), { ...item, failed: '' }]);
    try {
      await item.send();
      setPending((list) => list.filter((p) => p.id !== item.id));
    } catch (err) {
      setPending((list) => list.map((p) => (p.id === item.id ? { ...p, failed: errorText(err) } : p)));
    }
  }
  /** Shows the message at once; a failed send stays visible with retry and discard. */
  function queue(label: string, build: () => Promise<SendMessageInput>) {
    const send = async () => {
      const body = await build();
      merge((await api<{ message: MessageDto }>(`/tasks/${taskId}/messages`, { method: 'POST', body })).message);
    };
    void attempt({ id: Date.now() + Math.random(), label, failed: '', send });
  }

  const scroller = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const fromBottom = useRef(0);
  const firstId = messages[0]?.id;
  const lastId = messages.at(-1)?.id;
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [lastId, pending.length]);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && !stick.current) el.scrollTop = el.scrollHeight - fromBottom.current;
  }, [firstId]);

  const { hasNextPage, isFetchingNextPage, fetchNextPage } = query;
  useEffect(() => {
    if (!top.current || !hasNextPage || isFetchingNextPage) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      const el = scroller.current!;
      fromBottom.current = el.scrollHeight - el.scrollTop;
      void fetchNextPage();
    }, { root: scroller.current });
    observer.observe(top.current);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  return (
    <section aria-label="Thread" className="flex h-full min-h-0 flex-col">
      <div
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
          fromBottom.current = el.scrollHeight - el.scrollTop;
        }}
        className="backdrop-dots flex-1 space-y-3 overflow-y-auto overscroll-contain p-3"
      >
        <div ref={top} />
        {query.isLoading && <Loading />}
        <ErrorNote>{query.error && errorText(query.error)}</ErrorNote>
        {isFetchingNextPage && <p className="text-center text-xs text-muted">Loading older messages…</p>}
        {query.data && !messages.length && !pending.length && <p className="py-10 text-center text-[13px] text-muted">No messages yet. Start the conversation.</p>}
        <ol aria-live="polite" className="space-y-3">
          {messages.map((m) => <Message key={m.id} message={m} members={members} meId={meId} isAdmin={isAdmin && canComment} canComment={canComment} merge={merge} />)}
          {pending.map((p) => (
            <li key={p.id} className="ml-auto max-w-[85%] animate-rise rounded-2xl rounded-br-md border border-dashed border-line bg-mine px-3 py-2 text-sm">
              <p className="whitespace-pre-wrap break-words text-muted">{p.label}</p>
              {p.failed ? (
                <p role="alert" className="mt-1 flex flex-wrap items-center gap-2 text-xs text-red-700 dark:text-red-400">
                  Not sent: {p.failed}
                  <button className="underline" onClick={() => void attempt(p)}>Retry</button>
                  <button className="underline" onClick={() => setPending((list) => list.filter((x) => x.id !== p.id))}>Discard</button>
                </p>
              ) : <p className="text-xs text-muted">Sending…</p>}
            </li>
          ))}
        </ol>
      </div>
      {canComment
        ? <Composer workspaceId={workspaceId} members={members} meId={meId} queue={(label, build) => { stick.current = true; queue(label, build); }} />
        : <p className="border-t border-line p-3 text-center text-[13px] text-muted">You have read-only access.</p>}
    </section>
  );
}

function Message({ message: m, members, meId, isAdmin, canComment, merge }: {
  message: MessageDto; members: MemberDto[]; meId: string; isAdmin: boolean; canComment: boolean; merge: (m: MessageDto) => void;
}) {
  const toast = useToast();
  const [draft, setDraft] = useState<string | null>(null);
  const mine = m.sender.id === meId && canComment;

  if (m.type === 'system') {
    return <li className="flex justify-center"><span title={when(m.createdAt)} className="rounded-full border border-line bg-raised px-3 py-1 text-center text-[11px] text-muted">{m.sender.name} · {m.text} · {time(m.createdAt)}</span></li>;
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    try {
      merge((await api<{ message: MessageDto }>(`/messages/${m.id}`, { method: 'PATCH', body: { text: draft } })).message);
      setDraft(null);
    } catch (err) { toast(errorText(err)); }
  }
  async function remove() {
    if (!confirm('Delete this message?')) return;
    try {
      await api(`/messages/${m.id}`, { method: 'DELETE' });
      merge({ ...m, text: '', image: null, voice: null, deletedAt: new Date().toISOString() });
    } catch (err) { toast(errorText(err)); }
  }

  const mentioned = members.filter((x) => m.mentions.includes(x.userId)).map((x) => `@${x.name}`);
  const parts = mentioned.length
    ? m.text.split(new RegExp(`(${mentioned.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`))
    : [m.text];

  const own = m.sender.id === meId;
  return (
    <li className={`group flex animate-rise items-end gap-2 ${own ? 'flex-row-reverse' : ''}`}>
      {!own && <Avatar name={m.sender.name} size="sm" />}
      <div className={`flex min-w-0 max-w-[85%] flex-col ${own ? 'items-end' : 'items-start'} ${draft !== null ? 'w-[85%]' : ''}`}>
        <div className={`max-w-full rounded-2xl border border-line px-3 py-2 shadow-soft ${own ? 'rounded-br-md bg-mine' : 'rounded-bl-md bg-raised'} ${draft !== null ? 'w-full' : ''}`}>
          {!own && <p className="mb-0.5 text-xs font-semibold text-accent">{m.sender.name}</p>}
          {m.deletedAt ? <p className="text-[13px] italic text-muted">Message deleted</p>
            : draft !== null ? (
              <form onSubmit={save} className="flex gap-2">
                <input autoFocus aria-label="Edit message" className="field" value={draft} maxLength={LIMITS.message} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setDraft(null); } }} />
                <button className="btn btn-primary" disabled={!draft.trim()}>Save</button>
              </form>
            ) : m.type === 'image' && m.image ? <ImageGrid images={[m.image]} />
              : m.type === 'voice' && m.voice ? <div className="w-60 max-w-full"><AudioPlayer src={m.voice.url} duration={m.voice.duration} /></div>
                : <p className="whitespace-pre-wrap break-words text-sm">{parts.map((s, i) => mentioned.includes(s) ? <b key={i} className="font-semibold text-accent">{s}</b> : s)}</p>}
          <p className="mt-0.5 text-right text-[10px] text-faint" title={when(m.createdAt)}>{m.editedAt && !m.deletedAt && 'edited · '}{time(m.createdAt)}</p>
        </div>
        {!m.deletedAt && (mine || isAdmin) && (
          <span className="mt-0.5 flex gap-3 px-1 text-[11px] font-medium text-muted transition-opacity pointer-fine:h-0 pointer-fine:opacity-0 pointer-fine:group-focus-within:h-auto pointer-fine:group-focus-within:opacity-100 pointer-fine:group-hover:h-auto pointer-fine:group-hover:opacity-100">
            {mine && m.type === 'text' && <button type="button" className="py-1 hover:text-fg" onClick={() => setDraft(m.text)}>Edit</button>}
            <button type="button" className="py-1 hover:text-red-600" onClick={() => void remove()}>Delete</button>
          </span>
        )}
      </div>
    </li>
  );
}

function Composer({ workspaceId, members, meId, queue }: {
  workspaceId: string; members: MemberDto[]; meId: string; queue: (label: string, build: () => Promise<SendMessageInput>) => void;
}) {
  const toast = useToast();
  const ready = useUploadsReady();
  const [text, setText] = useState('');
  const [recording, setRecording] = useState(false);
  const [voice, setVoice] = useState<Recording | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const typed = text.match(/(?:^|\s)@([^@\n]{0,30})$/)?.[1];
  const suggestions = typed === undefined ? [] : members.filter((m) => m.userId !== meId && m.name.toLowerCase().startsWith(typed.toLowerCase()) && m.name !== typed.trim()).slice(0, 5);

  function send() {
    const body = text.trim();
    if (!body) return;
    const mentions = members.filter((m) => body.includes(`@${m.name}`)).map((m) => m.userId);
    queue(body, async () => ({ type: 'text', text: body, mentions }));
    setText('');
  }
  function mention(name: string) {
    setText((t) => t.replace(/@[^@\n]{0,30}$/, `@${name} `));
    input.current?.focus();
  }

  return (
    <div className="safe-bottom space-y-2 border-t border-line bg-panel p-2.5">
      {suggestions.length > 0 && (
        <div className="flex flex-wrap gap-1" aria-label="Mention suggestions">
          {suggestions.map((m) => <button key={m.userId} type="button" className="chip animate-pop" onClick={() => mention(m.name)}>@{m.name}</button>)}
        </div>
      )}
      {recording && (
        <div className="flex animate-rise flex-wrap items-center gap-2">
          <VoiceRecorder value={voice} onChange={setVoice} />
          {voice && (
            <button type="button" className="btn btn-primary" onClick={() => {
              const clip = voice;
              queue('Voice note', async () => ({ type: 'voice', voice: await upload(workspaceId, 'audio', clip.blob, clip.duration) }));
              setVoice(null);
              setRecording(false);
            }}>Send voice note</button>
          )}
        </div>
      )}
      <div className="flex items-end gap-1.5">
        {ready ? (
          <>
            <label className="btn btn-ghost btn-icon cursor-pointer focus-within:outline-2" title="Send images">
              <Icon name="image" size={18} /><span className="sr-only">Send images</span>
              <input type="file" multiple accept={IMAGE_MIME.join(',')} className="sr-only" onChange={(e) => {
                for (const file of [...(e.target.files ?? [])].slice(0, LIMITS.images)) {
                  const problem = imageProblem(file);
                  if (problem) toast(problem);
                  else queue(`Photo: ${file.name}`, async () => ({ type: 'image', image: await upload(workspaceId, 'image', file) }));
                }
                e.target.value = '';
              }} />
            </label>
            <button type="button" className="btn btn-ghost btn-icon" aria-label="Voice message" aria-pressed={recording} onClick={() => { setRecording(!recording); setVoice(null); }}><Icon name="mic" size={18} /></button>
          </>
        ) : (
          <button type="button" className="btn btn-ghost btn-icon opacity-50" aria-label="Photos and voice messages" onClick={() => toast('Photos and voice messages switch on once media storage is connected')}><Icon name="image" size={18} /></button>
        )}
        <textarea
          ref={input} rows={1} className="field max-h-32 resize-none rounded-2xl [field-sizing:content]" aria-label="Message" placeholder="Message… @ to mention"
          maxLength={LIMITS.message} value={text} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}
        />
        <button type="button" className="btn btn-primary btn-icon rounded-full" aria-label="Send" disabled={!text.trim()} onClick={send}><Icon name="send" size={17} /></button>
      </div>
    </div>
  );
}
