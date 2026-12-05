'use client';
import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { loginSchema, registerSchema } from '@/shared';
import { api, errorText } from '@/lib/api';
import { closeRealtime } from '@/lib/realtime';
import { ErrorNote } from './ui';

/** Only same-site paths are followed after sign-in. */
const safeNext = (value: string | null) => (value && /^\/(?![/\\])/.test(value) ? value : '/');

export function AuthForm({ mode }: { mode: 'login' | 'register' }) {
  const register = mode === 'register';
  const client = useQueryClient();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [next, setNext] = useState('/');
  useEffect(() => setNext(safeNext(new URLSearchParams(window.location.search).get('next'))), []);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = Object.fromEntries(new FormData(e.currentTarget));
    const parsed = (register ? registerSchema : loginSchema).safeParse(form);
    if (!parsed.success) {
      const issue = parsed.error.issues[0]!;
      return setError(`${String(issue.path[0])}: ${issue.message}`);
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
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-4 p-4">
      <div>
        <h1 className="text-2xl font-bold text-accent">Chats</h1>
        <p className="text-sm text-muted">Every task is a conversation.</p>
      </div>
      <form onSubmit={submit} method="post" noValidate className="card space-y-3 p-4">
        <h2 className="font-semibold">{register ? 'Create your account' : 'Log in'}</h2>
        {register && <label className="block"><span className="label">Name</span><input name="name" autoComplete="name" className="field" required /></label>}
        <label className="block"><span className="label">Email</span><input name="email" type="email" autoComplete="email" className="field" required /></label>
        <label className="block"><span className="label">Password</span><input name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'} className="field" required /></label>
        <ErrorNote>{error}</ErrorNote>
        <button className="btn btn-primary w-full" disabled={busy}>{busy ? 'Please wait…' : register ? 'Sign up' : 'Log in'}</button>
      </form>
      <p className="text-sm text-muted">
        {register ? 'Already have an account? ' : 'New here? '}
        <Link className="text-accent underline" href={`${register ? '/login' : '/register'}?next=${encodeURIComponent(next)}`}>{register ? 'Log in' : 'Create an account'}</Link>
      </p>
    </main>
  );
}
