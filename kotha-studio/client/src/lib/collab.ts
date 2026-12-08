import { useCallback, useEffect, useRef, useState } from 'react';
import { readAccessToken } from './tokenStore';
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
  joinedAt?: number;
  lastSeen?: number;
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

type SceneSnapshot = {
  ok?: boolean;
  version?: number;
  scene?: BlueprintDoc | null;
  peers?: CollabPeer[];
};

type ApiBody<T> = { data?: T; error?: { message?: string } };

const ROOM_KEY = 'kotha:collab-room:';
const API_BASE = ((import.meta.env.VITE_API_URL as string | undefined)?.trim() || '/api/v1').replace(/\/$/, '');
const POLL_MS = 1000;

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

async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T | null> {
  let token = readAccessToken();
  if (!token) {
    try {
      const { refreshAccessToken } = await import('./studioSync');
      token = await refreshAccessToken();
    } catch {
      /* request will report a session error */
    }
  }
  const headers = new Headers(options.headers ?? {});
  if (options.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  if (token) headers.set('Authorization', `Bearer ${token}`);
  try {
    const response = await fetch(`${API_BASE}${path}`, { ...options, headers, credentials: 'include' });
    if (!response.ok) return null;
    const body = (await response.json().catch(() => null)) as ApiBody<T> | null;
    return (body?.data ?? null) as T | null;
  } catch {
    return null;
  }
}

function roomPath(room: string, action?: string): string {
  return `/collab/rooms/${encodeURIComponent(room)}${action ? `/${action}` : ''}`;
}

function emitRemote(scene: BlueprintDoc, applying: { current: boolean }, onRemote: (doc: BlueprintDoc) => void): void {
  applying.current = true;
  onRemote(scene);
  window.setTimeout(() => {
    applying.current = false;
  }, 80);
}

function withoutSelf(peers: CollabPeer[] | undefined, userId: string): CollabPeer[] {
  return (peers ?? []).filter((peer) => peer.id !== userId && peer.socketId !== userId);
}

type Options = {
  room: string | null;
  projectId: string;
  user: { id: string; name: string } | null;
  doc: BlueprintDoc;
  enabled: boolean;
  onRemote: (doc: BlueprintDoc) => void;
};

/**
 * Shared live room. MongoDB holds the latest scene + presence; HTTP polling
 * works on Vercel serverless or any multi-instance host. Conflict resolution is
 * shared last-write-wins per room, with monotonically increasing versions so stale polls cannot replace a newer scene.
 */
export function useCollab({ room, projectId, user, doc, enabled, onRemote }: Options) {
  const [status, setStatus] = useState<CollabStatus>('off');
  const [peers, setPeers] = useState<CollabPeer[]>([]);
  const [selfColor, setSelfColor] = useState('#6f6f6f');
  const [error, setError] = useState<string | null>(null);
  const version = useRef(0);
  const applying = useRef(false);
  const cursorTimer = useRef<number | null>(null);
  const cursorSent = useRef(0);
  const docRef = useRef(doc);
  docRef.current = doc;
  const onRemoteRef = useRef(onRemote);
  onRemoteRef.current = onRemote;
  const joined = useRef(false);
  const [authNonce, setAuthNonce] = useState(0);

  useEffect(() => {
    if (!enabled || !room || !user) {
      setStatus('off');
      setPeers([]);
      return;
    }

    let alive = true;
    let pollTimer: number | null = null;
    const userId = user.id;
    const userName = user.name;
    version.current = 0;
    joined.current = false;
    setStatus('connecting');
    setError(null);

    const tokenReady = async (): Promise<boolean> => {
      if (readAccessToken()) return true;
      try {
        const { refreshAccessToken } = await import('./studioSync');
        const fresh = await refreshAccessToken();
        if (fresh) {
          setAuthNonce((value) => value + 1);
          return true;
        }
      } catch {
        /* report session error below */
      }
      if (alive) {
        setStatus('error');
        setError('Your session is not available. Sign in again to open a live room.');
      }
      return false;
    };

    const start = async () => {
      if (!(await tokenReady()) || !alive) return;
      const share = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('share') ?? '' : '';
      const ack = await apiFetch<JoinAck>(roomPath(room, 'join'), {
        method: 'POST',
        body: JSON.stringify({ project: projectId, share, user: { id: userId, name: userName } }),
      });
      if (!alive) return;
      if (!ack?.ok) {
        setStatus('error');
        setError(ack?.error ?? 'Could not join the room. Check your access and try again.');
        return;
      }

      joined.current = true;
      version.current = ack.version ?? 0;
      if (ack.color) setSelfColor(ack.color);
      setPeers(withoutSelf(ack.peers, userId));
      setStatus('live');
      sound.connect();
      if (ack.scene) emitRemote(ack.scene, applying, onRemoteRef.current);

      const poll = async () => {
        if (!alive || !joined.current) return;
        const snapshot = await apiFetch<SceneSnapshot>(roomPath(room));
        if (!alive || !snapshot) return;
        const nextVersion = Number(snapshot.version) || 0;
        if (snapshot.peers) setPeers(withoutSelf(snapshot.peers, userId));
        if (snapshot.scene && nextVersion > version.current) {
          version.current = nextVersion;
          emitRemote(snapshot.scene, applying, onRemoteRef.current);
        } else if (nextVersion > version.current) version.current = nextVersion;
      };

      pollTimer = window.setInterval(() => void poll(), POLL_MS);
      await poll();
    };

    void start();

    return () => {
      alive = false;
      joined.current = false;
      if (pollTimer !== null) window.clearInterval(pollTimer);
      void apiFetch(roomPath(room, 'leave'), { method: 'POST', body: '{}' });
      setStatus('off');
      setPeers([]);
    };
    // The document is read from docRef when sending; no reconnect on each keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, room, projectId, user?.id, user?.name, authNonce]);

  // Push local edits after a short pause. Remote scenes do not echo back.
  useEffect(() => {
    if (!enabled || status !== 'live' || applying.current || !room) return;
    const timer = window.setTimeout(() => {
      if (!joined.current) return;
      const sentVersion = version.current + 1;
      void apiFetch<{ version?: number }>(roomPath(room, 'scene'), {
        method: 'POST',
        body: JSON.stringify({ scene: docRef.current, version: sentVersion }),
      }).then((result) => {
        if (typeof result?.version === 'number') version.current = Math.max(version.current, result.version);
      });
    }, 180);
    return () => window.clearTimeout(timer);
  }, [doc, enabled, room, status]);

  const sendCursor = useCallback(
    (x: number, y: number, floorId?: string, tool?: string) => {
      if (status !== 'live' || !room) return;
      const now = performance.now();
      if (now - cursorSent.current < 45) return;
      cursorSent.current = now;
      if (cursorTimer.current) window.clearTimeout(cursorTimer.current);
      void apiFetch(roomPath(room, 'cursor'), {
        method: 'POST',
        body: JSON.stringify({ x, y, floorId, tool }),
      });
    },
    [room, status],
  );

  const invite = useCallback(
    (to: string) =>
      new Promise<{ ok: boolean; error?: string; delivered?: number }>((resolve) => {
        if (status !== 'live' || !room) {
          resolve({ ok: false, error: 'Join a room before inviting someone.' });
          return;
        }
        void apiFetch<{ ok?: boolean; error?: string; delivered?: number }>(roomPath(room, 'invite'), {
          method: 'POST',
          body: JSON.stringify({ to }),
        }).then((result) => {
          resolve({ ok: Boolean(result?.ok), error: result?.error, delivered: result?.delivered });
        });
      }),
    [room, status],
  );

  return { status, peers, selfColor, error, sendCursor, invite };
}
