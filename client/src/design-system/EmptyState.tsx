import type { ReactNode } from 'react';

interface Props {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}
export function EmptyState({ title, children, action }: Props) {
  return (
    <div className="relative grid place-items-center px-4 py-24 text-center">
      <div aria-hidden className="glow pointer-events-none absolute inset-0 -z-10" />
      <h2 className="font-display text-3xl tracking-tight">{title}</h2>
      <p className="mt-3 max-w-sm text-muted">{children}</p>
      {action && <div className="mt-8">{action}</div>}
    </div>
  );
}
