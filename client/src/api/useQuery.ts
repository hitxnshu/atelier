import { useCallback, useEffect, useState } from 'react';
import { api } from './client';

interface State<T> {
  path: string;
  data?: T;
  error?: Error;
}

/** Loads a GET endpoint. Results from an old path are ignored. */
export function useQuery<T>(path: string) {
  const [state, setState] = useState<State<T> | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    api<T>(path).then(
      (data) => current && setState({ path, data }),
      (error: Error) => current && setState({ path, error }),
    );
    return () => {
      current = false;
    };
  }, [path, attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  const fresh = state?.path === path ? state : null;
  return { data: fresh?.data, error: fresh?.error, reload };
}
