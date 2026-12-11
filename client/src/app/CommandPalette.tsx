import * as Radix from '@radix-ui/react-dialog';
import { Command } from 'cmdk';
import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import { useWorkspaces } from '../api/workspaces';
import { useTheme } from '../lib/theme';
import { signOut } from './Shell';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onNewWorkspace: () => void;
}
const item =
  'cursor-pointer rounded-control px-3 py-2.5 text-sm data-[selected=true]:bg-line data-[selected=true]:text-ink';

export function CommandPalette({ open, onOpenChange, onNewWorkspace }: Props) {
  const list = useWorkspaces((s) => s.list);
  const toggleTheme = useTheme((s) => s.toggle);
  const navigate = useNavigate();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'k' || !(e.metaKey || e.ctrlKey)) return;
      e.preventDefault(); // Ctrl+K is the browser's address bar shortcut
      onOpenChange(!open);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onOpenChange]);

  const run = (action: () => unknown) => () => {
    onOpenChange(false);
    void action();
  };

  return (
    <Radix.Root open={open} onOpenChange={onOpenChange}>
      <Radix.Portal>
        <Radix.Overlay className="fixed inset-0 z-40 animate-[fade_200ms] bg-black/30" />
        <Radix.Content
          aria-describedby={undefined}
          className="pop fixed inset-x-4 top-[15vh] z-50 mx-auto max-w-xl overflow-hidden rounded-card border border-line bg-surface/80 shadow-soft backdrop-blur-xl"
        >
          <Radix.Title className="sr-only">Command palette</Radix.Title>
          <Command label="Command palette">
            <Command.Input
              placeholder="Where to?"
              className="w-full border-b border-line bg-transparent px-5 py-4 text-lg outline-none placeholder:text-muted"
            />
            <Command.List className="max-h-80 overflow-y-auto p-2 text-muted">
              <Command.Empty className="px-3 py-6 text-center text-sm">
                Nothing by that name.
              </Command.Empty>
              {list?.map((ws) => (
                <Command.Item
                  key={ws.id}
                  value={`${ws.name} ${ws.id}`}
                  className={item}
                  onSelect={run(() => navigate(`/app/w/${ws.id}`))}
                >
                  Go to {ws.name}
                </Command.Item>
              ))}
              <Command.Item className={item} onSelect={run(onNewWorkspace)}>
                New workspace
              </Command.Item>
              <Command.Item className={item} onSelect={run(toggleTheme)}>
                Switch theme
              </Command.Item>
              <Command.Item className={item} onSelect={run(signOut)}>
                Log out
              </Command.Item>
            </Command.List>
          </Command>
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  );
}
