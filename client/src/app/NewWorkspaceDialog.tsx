import { createWorkspaceSchema } from '@atelier/shared';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useWorkspaces } from '../api/workspaces';
import { Button } from '../design-system/Button';
import { Dialog } from '../design-system/Dialog';
import { Field } from '../design-system/Field';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}
export function NewWorkspaceDialog({ open, onOpenChange }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="New workspace">
      <Form onDone={() => onOpenChange(false)} />
    </Dialog>
  );
}

function Form({ onDone }: { onDone: () => void }) {
  const add = useWorkspaces((s) => s.add);
  const navigate = useNavigate();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const raw = { name: new FormData(e.currentTarget).get('name') };
    const parsed = createWorkspaceSchema.safeParse(raw);
    if (!parsed.success) return setError(parsed.error.issues[0]?.message);
    setBusy(true);
    try {
      const ws = await add(parsed.data.name);
      onDone();
      await navigate(`/app/w/${ws.id}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="grid gap-5">
      <Field
        label="Name"
        name="name"
        placeholder="The reading room"
        error={error}
        maxLength={80}
        autoComplete="off"
      />
      <Button type="submit" disabled={busy}>
        {busy ? 'Creating…' : 'Create workspace'}
      </Button>
    </form>
  );
}
