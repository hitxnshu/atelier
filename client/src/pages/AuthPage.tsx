import { loginSchema, signupSchema, type AuthResponse } from '@atelier/shared';
import { useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router';
import { ApiError, api, setSession } from '../api/client';
import { Button } from '../design-system/Button';
import { Field } from '../design-system/Field';
import { ThemeToggle } from '../design-system/ThemeToggle';

export default function AuthPage({ mode }: { mode: 'login' | 'signup' }) {
  const signup = mode === 'signup';
  const [fields, setFields] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string>();
  const [busy, setBusy] = useState(false);
  const { state } = useLocation();

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const raw = Object.fromEntries(new FormData(e.currentTarget));
    const parsed = (signup ? signupSchema : loginSchema).safeParse(raw);
    if (!parsed.success) {
      const errors: Record<string, string> = {};
      for (const i of parsed.error.issues) errors[String(i.path[0])] ??= i.message;
      setMessage(undefined);
      return setFields(errors);
    }
    setFields({});
    setMessage(undefined);
    setBusy(true);
    try {
      // Session (the parent route) sees the new session and redirects.
      setSession(await api<AuthResponse>(`/auth/${mode}`, { method: 'POST', body: parsed.data }));
    } catch (err) {
      if (err instanceof ApiError) {
        setFields(err.fields);
        setMessage(err.message);
      } else setMessage('We could not reach the server. Please try again.');
      setBusy(false);
    }
  }

  return (
    <div className="relative flex min-h-dvh flex-col overflow-hidden">
      <div
        aria-hidden
        className="glow absolute -top-40 left-1/2 -z-10 size-[50rem] -translate-x-1/2"
      />
      <header className="flex items-center justify-between p-6">
        <Link to="/" className="font-display text-xl tracking-tight">
          Atelier
        </Link>
        <ThemeToggle />
      </header>
      <main className="mx-auto w-full max-w-sm flex-1 px-6 pt-[8vh] pb-16">
        <h1 className="font-display text-4xl tracking-tight">
          {signup ? 'Make yourself a desk.' : 'Welcome back.'}
        </h1>
        <form onSubmit={(e) => void submit(e)} noValidate className="mt-8 grid gap-5">
          {signup && <Field label="Name" name="name" autoComplete="name" error={fields.name} />}
          <Field
            label="Email"
            name="email"
            type="email"
            autoComplete="email"
            error={fields.email}
          />
          <Field
            label="Password"
            name="password"
            type="password"
            autoComplete={signup ? 'new-password' : 'current-password'}
            error={fields.password}
          />
          {message && (
            <p role="alert" className="text-sm text-danger">
              {message}
            </p>
          )}
          <Button type="submit" disabled={busy}>
            {busy ? 'One moment…' : signup ? 'Create account' : 'Log in'}
          </Button>
        </form>
        <p className="mt-6 text-sm text-muted">
          {signup ? 'Already have an account? ' : 'New here? '}
          <Link
            to={signup ? '/login' : '/signup'}
            state={state}
            className="text-accent underline underline-offset-4"
          >
            {signup ? 'Log in' : 'Create an account'}
          </Link>
        </p>
      </main>
    </div>
  );
}
