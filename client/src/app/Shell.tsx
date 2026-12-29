import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { logout, useAuth } from '../api/client';
import { useWorkspaces } from '../api/workspaces';
import { Avatar } from '../design-system/Avatar';
import { Button } from '../design-system/Button';
import { Skeleton } from '../design-system/Skeleton';
import { ThemeToggle } from '../design-system/ThemeToggle';
import { toast } from '../design-system/Toast';
import { NotificationBell } from '../notifications/NotificationBell';
import { fadeInFocus, setFocused, useFocusMode } from '../lib/focus';
import { CommandPalette } from './CommandPalette';
import { NewWorkspaceDialog } from './NewWorkspaceDialog';

export function signOut() {
  logout().catch(() => toast.error('Could not sign out. Please try again.'));
}

export default function Shell() {
  const user = useAuth((s) => s.user);
  const { list, failed, load } = useWorkspaces();
  const [creating, setCreating] = useState(false);
  const [palette, setPalette] = useState(false);
  const { pathname } = useLocation();
  // The path the menu was opened on. Navigating changes the path, which closes the menu.
  const [menuPath, setMenuPath] = useState<string | null>(null);
  const menuOpen = menuPath === pathname;
  const focused = useFocusMode((s) => s.focused);

  // Focus mode ends when the mouse really moves (not the tiny jitter of a resting hand).
  useEffect(() => {
    if (!focused) return;
    const wake = (e: MouseEvent) => {
      if (Math.abs(e.movementX) + Math.abs(e.movementY) > 3) setFocused(false);
    };
    addEventListener('mousemove', wake);
    return () => removeEventListener('mousemove', wake);
  }, [focused]);

  useEffect(() => {
    // Clear first, so a different user on this browser never sees the last one's list.
    useWorkspaces.setState({ list: null, failed: false });
    void load();
  }, [load]);

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[15rem_1fr]">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:bg-surface focus:p-3"
      >
        Skip to content
      </a>
      <aside
        className={`border-line max-md:border-b md:sticky md:top-0 md:h-dvh md:border-r ${fadeInFocus(focused)}`}
      >
        <div className="flex h-full flex-col px-4 py-4">
          <div className="flex items-center gap-1">
            <Link to="/app" className="mr-auto px-2 font-display text-xl tracking-tight">
              Atelier
            </Link>
            {/* Keyed by user, so a different user on this browser never sees the last one's list. */}
            {user && <NotificationBell key={user.id} />}
            <Button
              variant="ghost"
              size="sm"
              className="md:hidden"
              aria-expanded={menuOpen}
              aria-controls="sidebar"
              onClick={() => setMenuPath(menuOpen ? null : pathname)}
            >
              Menu
            </Button>
          </div>
          <div
            id="sidebar"
            className={`${menuOpen ? 'flex' : 'hidden'} min-h-0 flex-1 flex-col md:flex`}
          >
            <Button
              variant="secondary"
              size="sm"
              className="mt-6 justify-between! text-muted"
              onClick={() => setPalette(true)}
            >
              Go to… <kbd className="font-mono text-xs">Ctrl K</kbd>
            </Button>
            <nav aria-label="Workspaces" className="mt-6 min-h-0 flex-1 overflow-y-auto">
              <p className="px-2 font-mono text-xs text-muted">Workspaces</p>
              <ul className="mt-2 grid gap-0.5">
                {list?.map((ws) => (
                  <li key={ws.id}>
                    <NavLink
                      to={`/app/w/${ws.id}`}
                      className={({ isActive }) =>
                        `block truncate rounded-control px-3 py-2 text-sm transition-colors hover:bg-line ${isActive ? 'bg-line font-medium' : 'text-muted'}`
                      }
                    >
                      {ws.name}
                    </NavLink>
                  </li>
                ))}
              </ul>
              {!list && !failed && <Skeleton className="mt-2 h-9" />}
              {failed && (
                <Button variant="ghost" size="sm" onClick={() => void load()}>
                  Could not load. Retry
                </Button>
              )}
              <Button
                variant="ghost"
                size="sm"
                className="mt-1 w-full justify-start"
                onClick={() => setCreating(true)}
              >
                + New workspace
              </Button>
            </nav>
            {user && (
              <div className="mt-4 flex items-center gap-2">
                <Avatar id={user.id} name={user.name} />
                <span className="min-w-0 flex-1 truncate text-sm">{user.name}</span>
                <ThemeToggle />
                <Button variant="ghost" size="sm" onClick={signOut}>
                  Log out
                </Button>
              </div>
            )}
          </div>
        </div>
      </aside>
      <main id="main" className="min-w-0 px-4 py-10 sm:px-8 md:py-16">
        <Outlet />
      </main>
      <CommandPalette
        open={palette}
        onOpenChange={setPalette}
        onNewWorkspace={() => setCreating(true)}
      />
      <NewWorkspaceDialog open={creating} onOpenChange={setCreating} />
    </div>
  );
}
