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

export function VoiceRecorder({ value, onChange }: { value: Recording | null; onChange: (next: Recording | null) => void }) {
  const [seconds, setSeconds] = useState<number | null>(null);
  const [problem, setProblem] = useState('');
  const [supported, setSupported] = useState(true);
  const recorder = useRef<MediaRecorder | null>(null);
  const timer = useRef<ReturnType<typeof setInterval>>(undefined);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    setSupported(typeof MediaRecorder !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia));
    return () => {
      mounted.current = false;
      clearInterval(timer.current);
      if (recorder.current?.state === 'recording') recorder.current.stop();
    };
  }, []);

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
    const rec = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 64_000 });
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
      onChange({ blob, duration, url: URL.createObjectURL(blob) });
    };
    rec.start();
    recorder.current = rec;
    setSeconds(0);
    timer.current = setInterval(() => {
      const elapsed = (Date.now() - began) / 1000;
      setSeconds(elapsed);
      if (elapsed >= LIMITS.voiceSeconds && rec.state === 'recording') rec.stop();
    }, 250);
  }

  async function pick(file: File | undefined) {
    if (!file) return;
    setProblem('');
    const url = URL.createObjectURL(file);
    const duration = await fileDuration(url);
    if (file.size > LIMITS.audioBytes || duration > LIMITS.voiceSeconds) return setProblem(`Audio must be ${LIMITS.voiceSeconds / 60} minutes and ${LIMITS.audioBytes / 1048576} MB or less.`);
    onChange({ blob: file, duration, url });
  }

  return (
    <div className="space-y-2">
      {value ? (
        <div className="flex flex-wrap items-center gap-2">
          <AudioPlayer src={value.url} duration={value.duration} />
          <button type="button" className="btn btn-danger" onClick={() => onChange(null)}>Discard</button>
        </div>
      ) : seconds !== null ? (
        <div className="flex items-center gap-3">
          <button type="button" className="btn btn-primary" onClick={() => recorder.current?.stop()}><Icon name="stop" />Stop</button>
          <span role="timer" className="text-sm tabular-nums"><span className="mr-1 animate-pulse text-red-600">●</span>{clock(seconds)} / {clock(LIMITS.voiceSeconds)}</span>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {supported && <button type="button" className="btn" onClick={() => void start()}><Icon name="mic" />Record voice note</button>}
          <label className="cursor-pointer text-xs text-muted underline focus-within:outline-2">
            {supported ? 'or attach an audio file' : 'Attach an audio file'}
            <input type="file" accept="audio/*" className="sr-only" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
        </div>
      )}
      {problem && <p role="alert" className="text-xs text-red-700 dark:text-red-400">{problem}</p>}
    </div>
  );
}
