import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { pushNotice } from './store';
import { sound } from './sound';
import type { BlueprintDoc } from '../blueprint/types';

export type CollabCursor = {
  x: number;
  y: number;
  floorId?: string;
  tool?: string;
};

export type CollabPeer = {
  id: string;
  socketId?: string;
  name: string;
  color: string;
  cursor?: CollabCursor;
};

export type CollabStatus = 'off' | 'connecting' | 'live' | 'error';

type JoinAck = {
  ok?: boolean;
  error?: string;
  room?: string;
  color?: string;
  version?: number;
  scene?: BlueprintDoc | null;
  peers?: CollabPeer[];
};

type SceneEvent = { scene?: BlueprintDoc; version?: number; from?: string };

const ROOM_KEY = 'kotha:collab-room:';

/** A stable, unguessable room id per plan. It travels in the share link. */
export function roomFor(projectId: string): string {
  const key = `${ROOM_KEY}${projectId}`;
  try {
    const saved = window.localStorage.getItem(key);
    if (saved) return saved;
    const bytes = crypto.getRandomValues(new Uint8Array(9));
    const id = [...bytes].map((value) => value.toString(16).padStart(2, '0')).join('');
    window.localStorage.setItem(key, id);
    return id;
  } catch {
    return projectId;
  }
}

export function rememberRoom(projectId: string, room: string): void {
  try {
    window.localStorage.setItem(`${ROOM_KEY}${projectId}`, room);
  } catch {
    /* session only */
  }
}

/** Loopback hosts are only useful on the machine running the relay. */
function isLoopback(url: string): boolean {
  try {
    const host = new URL(url).hostname;
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host.endsWith('.localhost');
  } catch {
    return false;
  }
}

/**
 * The relay address from the build, when it is usable here. A stale
 * localhost or http override would leave visitors with a room that never
 * connects, so production falls back to the same-origin relay.
 */
function relayOverride(): string | null {
  const raw = (import.meta.env.VITE_COLLAB_URL as string | undefined)?.trim();
  if (!raw) return null;
  if (!import.meta.env.DEV && isLoopback(raw)) return null;
  if (!import.meta.env.DEV && window.location.protocol === 'https:' && raw.startsWith('http:')) return null;
  return raw.replace(/\/$/, '');
}

/** True when this page is served by a local dev/preview server. */
function onLoopback(): boolean {
  const host = window.location.hostname;
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host.endsWith('.localhost');
}

export function collabUrl(): string {
  const override = relayOverride();
  if (override) return override;
  if (import.meta.env.DEV || onLoopback()) return 'http://localhost:4000';
  // The Vercel deployment serves the relay from api/socket-io.ts on the same
  // origin, so no cross-origin configuration is needed.
  return window.location.origin;
}

/** Socket.IO path: local server or the Vercel function. */
export function collabPath(): string {
  if (relayOverride()) return '/collab';
  if (import.meta.env.DEV || onLoopback()) return '/collab';
  return '/api/socket-io/collab';
}

/** Vercel Functions need the WebSocket transport; a long-lived server can poll. */
export function collabTransports(): Array<'websocket' | 'polling'> {
  if (relayOverride()) return ['websocket', 'polling'];
  if (import.meta.env.DEV || onLoopback()) return ['websocket', 'polling'];
  return ['websocket'];
}

type Options = {
  room: string | null;
  user: { id: string; name: string } | null;
  doc: BlueprintDoc;
  enabled: boolean;
  onRemote: (doc: BlueprintDoc) => void;
};

/**
 * Excalidraw-style live room for one plan. The server relays the latest scene
 * and cursors; the local document stays authoritative until a remote scene
 * arrives. It is deliberately opt-in: nothing connects until the editor is
 * opened with a room link or the Share dialog is switched on.
 */
export function useCollab({ room, user, doc, enabled, onRemote }: Options) {
  const [status, setStatus] = useState<CollabStatus>('off');
  const [peers, setPeers] = useState<CollabPeer[]>([]);
  const [selfColor, setSelfColor] = useState('#6f6f6f');
  const [error, setError] = useState<string | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const version = useRef(0);
  const applying = useRef(false);
  const cursorTimer = useRef<number | null>(null);
  const cursorSent = useRef(0);
  const docRef = useRef(doc);
  docRef.current = doc;
  const onRemoteRef = useRef(onRemote);
  onRemoteRef.current = onRemote;
  const joined = useRef(false);

  useEffect(() => {
    if (!enabled || !room || !user) {
      setStatus('off');
      setPeers([]);
      return;
    }

    const socket = io(collabUrl(), {
      path: collabPath(),
      transports: collabTransports(),
      reconnection: true,
      timeout: 6000,
    });
    socketRef.current = socket;
    joined.current = false;
    setStatus('connecting');
    setError(null);

    socket.on('connect', () => {
      socket.emit('collab:identify', { id: user.id, name: user.name });
      socket.emit(
        'collab:join',
        { room, user: { id: user.id, name: user.name } },
        (ack: JoinAck) => {
          if (!ack?.ok) {
            setStatus('error');
            setError(ack?.error ?? 'Could not join the room.');
            return;
          }
          joined.current = true;
          version.current = ack.version ?? 0;
          if (ack.color) setSelfColor(ack.color);
          setPeers((ack.peers ?? []).filter((peer) => peer.id !== user.id));
          setStatus('live');
          sound.connect();
          if (ack.scene) {
            applying.current = true;
            onRemoteRef.current(ack.scene);
            window.setTimeout(() => {
              applying.current = false;
            }, 80);
          }
        },
      );
    });

    socket.on('connect_error', () => {
      setStatus('error');
      setError('The co-op relay is offline. Try again in a moment.');
    });

    socket.on('disconnect', () => {
      joined.current = false;
      setStatus('connecting');
    });

    socket.on('collab:peers', (list: CollabPeer[]) => {
      setPeers((list ?? []).filter((peer) => peer.id !== user.id));
    });

    socket.on('collab:cursor', (payload: CollabCursor & { id?: string; userId?: string }) => {
      const key = payload.userId ?? payload.id;
      if (!key) return;
      setPeers((current) =>
        current.map((peer) =>
          peer.id === key || peer.socketId === key
            ? {
                ...peer,
                cursor: {
                  x: payload.x,
                  y: payload.y,
                  floorId: payload.floorId,
                  tool: payload.tool,
                },
              }
            : peer,
        ),
      );
    });

    socket.on('collab:scene', (payload: SceneEvent) => {
      if (!payload?.scene) return;
      const nextVersion = Number(payload.version) || 0;
      if (nextVersion && nextVersion < version.current) return;
      version.current = nextVersion;
      applying.current = true;
      onRemoteRef.current(payload.scene);
      window.setTimeout(() => {
        applying.current = false;
      }, 80);
    });

    socket.on('collab:invite', (invite: { from?: string; project?: string }) => {
      pushNotice(`${invite.from ?? 'Someone'} invited you to “${invite.project ?? 'a plan'}”.`, 'info');
    });

    return () => {
      socket.emit('collab:leave', { room });
      socket.disconnect();
      socketRef.current = null;
      joined.current = false;
      setStatus('off');
      setPeers([]);
    };
    // The document is not a dependency: it is read from docRef when sending.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, room, user?.id, user?.name]);

  // Push local edits after a short pause. Remote scenes do not echo back.
  useEffect(() => {
    if (!enabled || status !== 'live' || applying.current) return;
    const socket = socketRef.current;
    if (!socket || !joined.current) return;
    const timer = window.setTimeout(() => {
      version.current += 1;
      socket.emit('collab:scene', {
        room,
        scene: docRef.current,
        version: version.current,
      });
    }, 180);
    return () => window.clearTimeout(timer);
  }, [doc, enabled, room, status]);

  const sendCursor = useCallback(
    (x: number, y: number, floorId?: string, tool?: string) => {
      const socket = socketRef.current;
      if (!socket || status !== 'live' || !room) return;
      const now = performance.now();
      if (now - cursorSent.current < 45) return;
      cursorSent.current = now;
      if (cursorTimer.current) window.clearTimeout(cursorTimer.current);
      socket.emit('collab:cursor', { room, x, y, floorId, tool });
    },
    [room, status],
  );

  const invite = useCallback(
    (to: string) =>
      new Promise<{ ok: boolean; error?: string; delivered?: number }>((resolve) => {
        const socket = socketRef.current;
        if (!socket || status !== 'live') {
          resolve({ ok: false, error: 'Join a room before inviting someone.' });
          return;
        }
        socket.emit(
          'collab:invite',
          { to, room, project: docRef.current.name, from: user?.name ?? 'A designer' },
          (ack: { ok?: boolean; error?: string; delivered?: number }) =>
            resolve({ ok: Boolean(ack?.ok), error: ack?.error, delivered: ack?.delivered }),
        );
      }),
    [room, status, user?.name],
  );

  return { status, peers, selfColor, error, sendCursor, invite };
}
