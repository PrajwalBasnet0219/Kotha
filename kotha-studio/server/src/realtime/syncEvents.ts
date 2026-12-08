import { EventEmitter } from 'node:events';

export type SyncChangedEvent = {
  kind: 'projects' | 'profile' | 'activity';
  projectId?: string;
  actorId?: string;
  at: string;
};

const events = new EventEmitter();

/** Fan out lightweight invalidations; clients pull authorized snapshots. */
export function emitSyncChanged(
  kind: SyncChangedEvent['kind'] = 'projects',
  detail: { projectId?: string; actorId?: string } = {},
): void {
  const event: SyncChangedEvent = { kind, ...detail, at: new Date().toISOString() };
  events.emit('changed', event);
}

export function onSyncChanged(listener: (event: SyncChangedEvent) => void): () => void {
  events.on('changed', listener);
  return () => events.off('changed', listener);
}
