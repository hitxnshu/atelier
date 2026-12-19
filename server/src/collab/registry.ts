import type { Hocuspocus } from '@hocuspocus/server';
import type { CollabContext } from './collab';

/**
 * The running collaboration server, so REST routes can reach live documents (revocation on Day 3,
 * restoring a version on Day 4). One per process; set at startup and by tests.
 */
let instance: Hocuspocus<CollabContext> | null = null;

export function registerCollab(collab: Hocuspocus<CollabContext> | null) {
  instance = collab;
}

export const getCollab = (): Hocuspocus<CollabContext> | null => instance;
