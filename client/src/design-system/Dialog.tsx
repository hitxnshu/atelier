import * as Radix from '@radix-ui/react-dialog';
import type { ReactNode } from 'react';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
}
/** Radix handles the focus trap, Escape, and returning focus to the trigger. */
export function Dialog({ open, onOpenChange, title, description, children }: Props) {
  return (
    <Radix.Root open={open} onOpenChange={onOpenChange}>
      <Radix.Portal>
        <Radix.Overlay className="fixed inset-0 z-40 animate-[fade_200ms] bg-black/40" />
        <div className="pointer-events-none fixed inset-0 z-50 grid place-items-center p-4">
          <Radix.Content
            {...(description ? {} : { 'aria-describedby': undefined })}
            className="pop pointer-events-auto max-h-full w-full max-w-md overflow-y-auto rounded-card border border-line bg-surface p-6 shadow-soft"
          >
            <Radix.Title className="font-display text-2xl tracking-tight">{title}</Radix.Title>
            {description && (
              <Radix.Description className="mt-2 text-muted">{description}</Radix.Description>
            )}
            <div className="mt-6">{children}</div>
          </Radix.Content>
        </div>
      </Radix.Portal>
    </Radix.Root>
  );
}
