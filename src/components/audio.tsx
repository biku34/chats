'use client';
import { useEffect, useRef, useState } from 'react';
import { LIMITS } from '@/shared';
import { clock } from '@/lib/format';
import { Icon } from './icons';

export function AudioPlayer({ src, duration }: { src: string; duration?: number }) {
  const ref = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  // Browser-recorded WebM often reports an infinite duration, so prefer the stored one.
  const [loaded, setLoaded] = useState(0);
  const total = duration || loaded;
  return (
    <div className="flex w-full max-w-sm items-center gap-2.5 rounded-full border border-line bg-sunken py-1 pl-1 pr-3">
      <audio ref={ref} src={src} preload="metadata"
        onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setTime(0)}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => Number.isFinite(e.currentTarget.duration) && setLoaded(e.currentTarget.duration)} />
      <button type="button" className="btn btn-primary btn-icon btn-sm rounded-full" aria-label={playing ? 'Pause voice note' : 'Play voice note'}
        onClick={() => (playing ? ref.current?.pause() : void ref.current?.play())}>
        <Icon name={playing ? 'pause' : 'play'} size={13} />
      </button>
      <input type="range" aria-label="Playback position" className="min-w-0 flex-1 accent-[var(--accent)]"
        min={0} max={total || 1} step={0.1} value={Math.min(time, total || 1)}
        onChange={(e) => {
          const next = Number(e.target.value);
          if (ref.current) ref.current.currentTime = next;
          setTime(next);
        }} />
      <span className="shrink-0 text-xs tabular-nums text-muted">{clock(time)} / {clock(total)}</span>
    </div>
  );
}

export interface Recording { blob: Blob; duration: number; url: string }

const MIME = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];

const fileDuration = (url: string) =>
  new Promise<number>((resolve) => {
    const probe = new Audio(url);
    probe.onloadedmetadata = () => resolve(Number.isFinite(probe.duration) ? probe.duration : 0);
    probe.onerror = () => resolve(0);
  });

/** Records or attaches voice notes, any number up to `max`; each one can be played back and removed. */
export function VoiceRecorder({ value, onChange, max = LIMITS.voiceNotes }: {
  value: Recording[]; onChange: (next: Recording[]) => void; max?: number;
}) {
  const [seconds, setSeconds] = useState<number | null>(null);
  const [problem, setProblem] = useState('');
  const [supported, setSupported] = useState(true);
  const recorder = useRef<MediaRecorder | null>(null);
  const timer = useRef<ReturnType<typeof setInterval>>(undefined);
  const mounted = useRef(true);
  // A recording ends long after it starts, so it adds itself to the notes as they are by then.
  const latest = useRef(value);
  latest.current = value;
  const full = value.length >= max;

  useEffect(() => {
    mounted.current = true;
    setSupported(typeof MediaRecorder !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia));
    return () => {
      mounted.current = false;
      clearInterval(timer.current);
      if (recorder.current?.state === 'recording') recorder.current.stop();
    };
  }, []);

  const add = (note: Recording) => onChange([...latest.current, note].slice(0, max));

  async function start() {
    setProblem('');
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      setProblem((err as DOMException).name === 'NotAllowedError'
        ? 'Microphone access is blocked. Allow it in your browser’s site settings, or attach an audio file.'
        : 'No microphone is available. You can attach an audio file instead.');
      return;
    }
    const mimeType = MIME.find((m) => MediaRecorder.isTypeSupported(m));
    let rec: MediaRecorder;
    try {
      rec = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 64_000 });
    } catch {
      stream.getTracks().forEach((t) => t.stop());
      return setProblem('This browser cannot record audio. You can attach an audio file instead.');
    }
    const chunks: Blob[] = [];
    const began = Date.now();
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = () => {
      clearInterval(timer.current);
      stream.getTracks().forEach((t) => t.stop());
      if (!mounted.current) return;
      setSeconds(null);
      const blob = new Blob(chunks, { type: rec.mimeType });
      const duration = Math.min((Date.now() - began) / 1000, LIMITS.voiceSeconds);
      add({ blob, duration, url: URL.createObjectURL(blob) });
    };
    try {
      rec.start();
    } catch {
      stream.getTracks().forEach((t) => t.stop());
      return setProblem('The microphone could not start. Try again, or attach an audio file.');
    }
    recorder.current = rec;
    setSeconds(0);
    timer.current = setInterval(() => {
      const elapsed = (Date.now() - began) / 1000;
      setSeconds(elapsed);
      if (elapsed >= LIMITS.voiceSeconds && rec.state === 'recording') rec.stop();
    }, 250);
  }

  async function pick(files: FileList | null) {
    if (!files?.length) return;
    setProblem('');
    const room = max - latest.current.length;
    const added: Recording[] = [];
    for (const file of [...files].slice(0, room)) {
      const url = URL.createObjectURL(file);
      const duration = await fileDuration(url);
      if (file.size > LIMITS.audioBytes || duration > LIMITS.voiceSeconds) {
        setProblem(`Audio must be ${LIMITS.voiceSeconds / 60} minutes and ${LIMITS.audioBytes / 1048576} MB or less.`);
        continue;
      }
      added.push({ blob: file, duration, url });
    }
    if (files.length > room) setProblem(`Up to ${LIMITS.voiceNotes} voice notes per task`);
    if (added.length) onChange([...latest.current, ...added]);
  }

  return (
    <div className="space-y-2">
      {value.length > 0 && (
        <ul className="space-y-2">
          {value.map((note, i) => (
            <li key={note.url} className="flex flex-wrap items-center gap-2 animate-pop">
              <AudioPlayer src={note.url} duration={note.duration} />
              <button type="button" className="btn btn-danger" aria-label={`Discard voice note ${i + 1}`}
                onClick={() => onChange(value.filter((_, j) => j !== i))}>Discard</button>
            </li>
          ))}
        </ul>
      )}
      {seconds !== null ? (
        <div className="flex items-center gap-3">
          <button type="button" className="btn btn-primary" onClick={() => recorder.current?.stop()}><Icon name="stop" />Stop</button>
          <span role="timer" className="text-sm tabular-nums"><span className="mr-1 animate-pulse text-red-600">●</span>{clock(seconds)} / {clock(LIMITS.voiceSeconds)}</span>
        </div>
      ) : full ? (
        <p className="text-xs text-muted">That is the most voice notes one task can hold ({max}).</p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {supported && <button type="button" className="btn" onClick={() => void start()}><Icon name="mic" />{value.length ? 'Record another' : 'Record voice note'}</button>}
          <label className="cursor-pointer text-xs text-muted underline focus-within:outline-2">
            {value.length ? 'or attach more audio files' : supported ? 'or attach an audio file' : 'Attach an audio file'}
            <input type="file" multiple accept="audio/*" className="sr-only" onChange={(e) => { void pick(e.target.files); e.target.value = ''; }} />
          </label>
        </div>
      )}
      {problem && <p role="alert" className="text-xs text-red-700 dark:text-red-400">{problem}</p>}
    </div>
  );
}
