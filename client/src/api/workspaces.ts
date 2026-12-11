import type { WorkspaceDTO } from '@atelier/shared';
import { create } from 'zustand';
import { api } from './client';

interface State {
  list: WorkspaceDTO[] | null;
  failed: boolean;
  load: () => Promise<void>;
  add: (name: string) => Promise<WorkspaceDTO>;
}

export const useWorkspaces = create<State>((set, get) => ({
  list: null,
  failed: false,
  load: async () => {
    try {
      const { workspaces } = await api<{ workspaces: WorkspaceDTO[] }>('/workspaces');
      set({ list: workspaces, failed: false });
    } catch {
      set({ failed: true });
    }
  },
  add: async (name) => {
    const { workspace } = await api<{ workspace: WorkspaceDTO }>('/workspaces', {
      method: 'POST',
      body: { name },
    });
    set({ list: [workspace, ...(get().list ?? [])] });
    return workspace;
  },
}));
