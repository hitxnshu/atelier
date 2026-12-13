import { useEffect } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router';
import { boot, useAuth } from '../api/client';
import { Button } from '../design-system/Button';
import { EmptyState } from '../design-system/EmptyState';
import { Skeleton } from '../design-system/Skeleton';

/** Sends people to the right side of the login wall. UX only: the server enforces access. */
export default function Session({ need }: { need: 'in' | 'out' }) {
  const status = useAuth((s) => s.status);
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;

  useEffect(() => {
    if (useAuth.getState().status === 'loading') void boot();
  }, []);

  // A sleeping free-tier server takes up to a minute to wake, so keep knocking.
  useEffect(() => {
    if (status !== 'unreachable') return;
    const retry = setInterval(() => void boot(), 5000);
    return () => clearInterval(retry);
  }, [status]);

  if (status === 'loading')
    return (
      <div className="mx-auto grid max-w-md gap-4 px-6 pt-40" role="status" aria-label="Loading">
        <Skeleton className="h-10 w-2/3" />
        <Skeleton className="h-11" />
        <Skeleton className="h-11" />
      </div>
    );
  if (status === 'unreachable')
    return (
      <EmptyState
        title="The studio is waking up"
        action={<Button onClick={() => void boot()}>Try again</Button>}
      >
        We could not reach the server. It can take up to a minute after a quiet spell, and this page
        keeps trying on its own.
      </EmptyState>
    );
  if (need === 'in' && status === 'out')
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (need === 'out' && status === 'in') return <Navigate to={from ?? '/app'} replace />;
  return <Outlet />;
}
