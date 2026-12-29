import { ROLES, addMemberSchema, can, type MemberDTO, type Role } from '@atelier/shared';
import { useState, type FormEvent } from 'react';
import { api } from '../api/client';
import { useQuery } from '../api/useQuery';
import { Avatar } from '../design-system/Avatar';
import { Button } from '../design-system/Button';
import { Field, inputClass } from '../design-system/Field';
import { toast } from '../design-system/Toast';
import { Skeleton } from '../design-system/Skeleton';

interface Props {
  workspaceId: string;
  role: Role;
  /** Called after any change. The caller's own role may have changed too. */
  onChange: () => void;
}
const RoleOptions = () =>
  ROLES.map((r) => (
    <option key={r} value={r}>
      {r.charAt(0).toUpperCase() + r.slice(1)}
    </option>
  ));

export function Members({ workspaceId, role, onChange }: Props) {
  const base = `/workspaces/${workspaceId}/members`;
  const { data, error, reload } = useQuery<{ members: MemberDTO[] }>(base);
  const [formError, setFormError] = useState<string>();
  const manage = can(role, 'members:manage');

  async function change(path: string, method: 'POST' | 'PATCH' | 'DELETE', body?: unknown) {
    try {
      await api(path, { method, body });
      onChange();
    } finally {
      reload();
    }
  }
  const tryChange = (...args: Parameters<typeof change>) =>
    void change(...args).catch((e: Error) => toast.error(e.message));

  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const parsed = addMemberSchema.safeParse(Object.fromEntries(new FormData(form)));
    if (!parsed.success) return setFormError(parsed.error.issues[0]?.message);
    try {
      await change(base, 'POST', parsed.data);
      setFormError(undefined);
      form.reset();
    } catch (err) {
      setFormError((err as Error).message);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-5">
      <h2 className="font-display text-xl">Members</h2>
      {error && <p className="text-sm text-danger">{error.message}</p>}
      {!data && !error && <Skeleton className="h-10" />}
      <ul className="grid grid-cols-1 gap-3">
        {data?.members.map((m) => (
          <li key={m.userId} className="flex items-center gap-3">
            <Avatar id={m.userId} name={m.name} />
            <div className="min-w-0 flex-1 text-sm">
              <p className="truncate">{m.name}</p>
              <p className="truncate text-muted">{m.email}</p>
            </div>
            {manage ? (
              <>
                <select
                  aria-label={`Role for ${m.name}`}
                  value={m.role}
                  onChange={(e) =>
                    tryChange(`${base}/${m.userId}`, 'PATCH', { role: e.target.value })
                  }
                  className="rounded-control border border-line-strong bg-surface px-2 py-1.5 text-sm"
                >
                  <RoleOptions />
                </select>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Remove ${m.name}`}
                  onClick={() => tryChange(`${base}/${m.userId}`, 'DELETE')}
                >
                  ✕
                </Button>
              </>
            ) : (
              <span className="font-mono text-xs text-muted">{m.role}</span>
            )}
          </li>
        ))}
      </ul>
      {manage && (
        <form
          onSubmit={(e) => void add(e)}
          noValidate
          className="grid grid-cols-1 gap-3 border-t border-line pt-5"
        >
          <Field
            label="Add someone by email"
            name="email"
            type="email"
            error={formError}
            placeholder="They need an Atelier account"
          />
          <div className="flex gap-3">
            <select name="role" aria-label="Role" defaultValue="editor" className={inputClass}>
              <RoleOptions />
            </select>
            <Button type="submit">Add</Button>
          </div>
        </form>
      )}
    </div>
  );
}
