'use client';
import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { loginSchema, registerSchema } from '@/shared';
import { api, errorText } from '@/lib/api';
import { closeRealtime } from '@/lib/realtime';
import { Icon, Wordmark, type IconName } from './icons';
import { ErrorNote } from './ui';

/** Only same-site paths are followed after sign-in. */
const safeNext = (value: string | null) => (value && /^\/(?![/\\])/.test(value) ? value : '/');

const POINTS: [IconName, string, string][] = [
  ['chat', 'Post it like a message', 'Text, photos and a voice note in one go.'],
  ['calendar', 'Priority you can see', 'Priority and deadline on every task.'],
  ['check', 'Done means done', 'One tap updates both dashboards, live.'],
];

export function AuthForm({ mode }: { mode: 'login' | 'register' }) {
  const register = mode === 'register';
  const client = useQueryClient();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [next, setNext] = useState('/');
  useEffect(() => {
    const target = safeNext(new URLSearchParams(window.location.search).get('next'));
    setNext(target);
    // Already signed in (e.g. the installed app reopened here): go straight on.
    if (!register) api('/me').then(() => window.location.replace(target), () => {});
  }, [register]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const invite = next.match(/^\/invite\/([\w-]+)/)?.[1];
    const form = { ...Object.fromEntries(new FormData(e.currentTarget)), ...(register && invite ? { invite } : {}) };
    const parsed = (register ? registerSchema : loginSchema).safeParse(form);
    if (!parsed.success) {
      const issue = parsed.error.issues[0]!;
      const field = String(issue.path[0]);
      return setError(`${field.charAt(0).toUpperCase()}${field.slice(1)}: ${issue.message}`);
    }
    setBusy(true);
    setError('');
    try {
      await api(`/auth/${mode}`, { method: 'POST', body: parsed.data });
      closeRealtime();
      client.clear();
      window.location.assign(next);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <main className="safe-x grid min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      <section className="relative hidden flex-col justify-between overflow-hidden bg-[#15132e] p-12 text-white lg:flex">
        <div aria-hidden="true" className="absolute -left-40 -top-40 size-[34rem] rounded-full bg-[#6d63f5]/35 blur-3xl" />
        <div aria-hidden="true" className="absolute -bottom-48 right-[-8rem] size-[30rem] rounded-full bg-[#2dd4bf]/20 blur-3xl" />
        <img src="/brand/sam-logo-dark.svg" alt="SAM" className="relative h-10 self-start" />
        <div className="relative max-w-md space-y-8">
          <h2 className="text-4xl font-bold leading-[1.1] tracking-tight">Every task is a conversation.</h2>
          <ul className="space-y-4">
            {POINTS.map(([icon, title, text], i) => (
              <li key={title} className="flex animate-rise gap-3.5" style={{ animationDelay: `${i * 90}ms` }}>
                <span className="flex size-10 items-center justify-center rounded-xl border border-white/15 bg-white/10"><Icon name={icon} size={18} /></span>
                <span><span className="block text-sm font-semibold">{title}</span><span className="block text-[13px] text-white/65">{text}</span></span>
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-white/45">SAM · the tracker that talks back</p>
      </section>

      <section className="safe-bottom safe-top flex items-center justify-center p-5">
        <div className="w-full max-w-sm animate-rise space-y-6">
          <div className="flex justify-center lg:hidden"><Wordmark height={40} /></div>
          <div className="text-center lg:text-left">
            <h1 className="text-2xl font-bold tracking-tight">{register ? 'Create your account' : 'Welcome back'}</h1>
            <p className="mt-1 text-sm text-muted">{register ? 'Use your work email to find your team.' : 'Log in to your workspace.'}</p>
          </div>
          <form onSubmit={submit} method="post" noValidate className="space-y-3.5">
            {register && <label className="block"><span className="label">Name</span><input name="name" autoComplete="name" className="field h-11" required /></label>}
            <label className="block"><span className="label">{register ? 'Work email' : 'Email or username'}</span><input name="email" type={register ? 'email' : 'text'} autoComplete={register ? 'email' : 'username'} autoCapitalize="none" spellCheck={false} placeholder={register ? 'you@company.com' : 'you@company.com or your name'} className="field h-11" required /></label>
            <label className="block"><span className="label">Password</span><input name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'} className="field h-11" required /></label>
            <ErrorNote>{error}</ErrorNote>
            <button className="btn btn-primary h-11 w-full text-sm" disabled={busy}>
              {busy && <span className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />}
              {busy ? 'Please wait' : register ? 'Create account' : 'Log in'}
            </button>
          </form>
          <p className="text-center text-[13px] text-muted lg:text-left">
            {register ? 'Already have an account? ' : 'New to SAM? '}
            <Link className="font-semibold text-accent hover:underline" href={`${register ? '/login' : '/register'}?next=${encodeURIComponent(next)}`}>{register ? 'Log in' : 'Create an account'}</Link>
          </p>
        </div>
      </section>
    </main>
  );
}
