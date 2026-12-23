import type { ApiErrorBody, AuthResponse, UserDTO } from '@atelier/shared';
import { create } from 'zustand';
import { deleteLocalCopies } from '../editor/localCopies';

interface AuthState {
  /** 'unreachable' means the server did not answer, which is not the same as signed out. */
  status: 'loading' | 'in' | 'out' | 'unreachable';
  user: UserDTO | null;
}
export const useAuth = create<AuthState>(() => ({ status: 'loading', user: null }));

// In memory only: an XSS bug cannot read it from storage, and it dies with the tab.
let accessToken: string | null = null;

export function setSession(session: AuthResponse | null) {
  accessToken = session?.accessToken ?? null;
  useAuth.setState({ status: session ? 'in' : 'out', user: session?.user ?? null });
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly fields: Record<string, string> = {},
  ) {
    super(message);
  }
}

async function toError(res: Response): Promise<ApiError> {
  const body = (await res.json().catch(() => null)) as ApiErrorBody | null;
  return new ApiError(
    res.status,
    body?.error?.message ?? 'Something went wrong. Please try again.',
    body?.error?.fields,
  );
}

let refreshing: Promise<boolean> | null = null;

/** Swaps the refresh cookie for a new session. Returns false when signed out. */
export function refresh(): Promise<boolean> {
  // Each refresh token works once, and reusing one signs the user out everywhere. So this tab
  // shares one request, and the lock makes other tabs wait for their turn.
  refreshing ??= withLock(async () => {
    const res = await fetch('/api/auth/refresh', { method: 'POST' });
    if (res.status === 401) {
      setSession(null);
      return false;
    }
    if (!res.ok) throw await toError(res);
    setSession((await res.json()) as AuthResponse);
    return true;
  }).finally(() => {
    refreshing = null;
  });
  return refreshing;
}

const withLock = <T>(fn: () => Promise<T>): Promise<T> =>
  navigator.locks
    ? (navigator.locks.request('atelier-refresh', fn) as unknown as Promise<T>)
    : fn();

/** Seconds until a JWT expires. Only read for timing; the server is what verifies it. */
function secondsLeft(token: string): number {
  try {
    const payload = JSON.parse(atob(token.split('.')[1] ?? '')) as { exp?: number };
    return (payload.exp ?? 0) - Date.now() / 1000;
  } catch {
    return 0;
  }
}

/** An access token with at least a minute left, for WebSocket connects and reconnects. */
export async function freshToken(): Promise<string> {
  if (!accessToken || secondsLeft(accessToken) < 60) await refresh().catch(() => false);
  return accessToken ?? '';
}

/** Restores the session when the app opens. */
export async function boot() {
  if (useAuth.getState().status === 'in') return;
  try {
    await refresh();
  } catch {
    useAuth.setState({ status: 'unreachable' });
  }
}

interface Options {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
}

export async function api<T>(path: string, { method = 'GET', body }: Options = {}): Promise<T> {
  const send = () =>
    fetch(`/api${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  let res = await send();
  // Only retry if we had a token: a 401 from the login form just means a wrong password.
  if (res.status === 401 && accessToken && (await refresh())) res = await send();
  if (!res.ok) throw await toError(res);
  return (res.status === 204 ? undefined : await res.json()) as T;
}

/**
 * A POST whose answer is read as a stream (server-sent events), with the same token handling as
 * api(): one retry after refreshing an expired token. Errors before the stream starts throw.
 */
export async function apiStream(
  path: string,
  body: unknown,
  signal: AbortSignal,
): Promise<Response> {
  const send = () =>
    fetch(`/api${path}`, {
      method: 'POST',
      signal,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: JSON.stringify(body),
    });
  let res = await send();
  if (res.status === 401 && accessToken && (await refresh())) res = await send();
  if (!res.ok || !res.body) throw await toError(res);
  return res;
}

export async function logout() {
  const userId = useAuth.getState().user?.id;
  try {
    await api('/auth/logout', { method: 'POST' });
  } finally {
    setSession(null);
    // Only on a real logout (a failed refresh may just be a network blip, and these may hold
    // edits made offline that have not reached the server yet). Even if the request failed:
    // the person asked to leave this browser clean.
    if (userId) await deleteLocalCopies(userId);
  }
}
