import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { corsOrigins } from '../config/env';
import { logger } from '../config/logger';

/**
 * Co-op rooms for the blueprint editor.
 *
 * One room per plan. A room holds the latest scene (the editor document) and
 * the people currently in it. The server is a relay, not a database: the scene
 * lives in memory, so a guest who joins late still gets the current drawing and
 * a restart simply starts from the host's next save. That is enough for the
 * studio's live-review flow and keeps the feature independent of Mongo.
 */

type Cursor = { x: number; y: number; floorId?: string; tool?: string };

type Peer = {
  id: string;
  name: string;
  color: string;
  joinedAt: number;
  cursor?: Cursor;
};

type Room = {
  id: string;
  scene: unknown;
  version: number;
  updatedAt: number;
  peers: Map<string, Peer>;
};

type JoinPayload = {
  room?: string;
  user?: { id?: string; name?: string };
};

type ScenePayload = {
  room?: string;
  scene?: unknown;
  version?: number;
};

type CursorPayload = {
  room?: string;
  x?: number;
  y?: number;
  floorId?: string;
  tool?: string;
};

type InvitePayload = {
  to?: string;
  room?: string;
  project?: string;
  from?: string;
};

const COLORS = ['#2f5d8a', '#a34a2a', '#4a6b3a', '#7a4a7a', '#8a6a2a', '#2f6a66'];

const rooms = new Map<string, Room>();

function roomFor(id: string): Room {
  const existing = rooms.get(id);
  if (existing) return existing;
  const room: Room = { id, scene: null, version: 0, updatedAt: Date.now(), peers: new Map() };
  rooms.set(id, room);
  return room;
}

function peerList(room: Room) {
  return [...room.peers.entries()].map(([socketId, peer]) => ({ ...peer, socketId }));
}

function pruneRooms(): void {
  const now = Date.now();
  for (const [id, room] of rooms) {
    if (room.peers.size === 0 && now - room.updatedAt > 1000 * 60 * 60 * 6) rooms.delete(id);
  }
}

export function attachCollab(server: HttpServer): void {
  const io = new Server(server, {
    path: '/collab',
    cors: { origin: corsOrigins, credentials: true },
    maxHttpBufferSize: 2 * 1024 * 1024,
  });

  const timer = setInterval(pruneRooms, 1000 * 60 * 10);
  timer.unref();

  io.on('connection', (socket) => {
    const joined = new Set<string>();

    socket.on('collab:identify', (payload: { id?: string; name?: string } = {}) => {
      const id = String(payload.id ?? '').trim();
      if (!id) return;
      socket.data.userId = id;
      socket.data.userName = String(payload.name ?? 'Guest').slice(0, 40);
      void socket.join(`user:${id}`);
    });

    socket.on('collab:join', (payload: JoinPayload = {}, ack?: (data: unknown) => void) => {
      const roomId = String(payload.room ?? '').trim();
      if (!roomId) {
        ack?.({ ok: false, error: 'A room is required.' });
        return;
      }

      const room = roomFor(roomId);
      const userId = String(payload.user?.id ?? socket.id).slice(0, 80);
      const name = String(payload.user?.name ?? 'Guest').slice(0, 40);
      const color = COLORS[room.peers.size % COLORS.length];

      room.peers.set(socket.id, { id: userId, name, color, joinedAt: Date.now() });
      joined.add(roomId);
      socket.data.userId = userId;
      socket.data.userName = name;
      void socket.join(roomId);
      void socket.join(`user:${userId}`);

      ack?.({
        ok: true,
        room: roomId,
        color,
        version: room.version,
        scene: room.scene,
        peers: peerList(room),
      });

      socket.to(roomId).emit('collab:peers', peerList(room));
      logger.debug({ room: roomId, userId, peers: room.peers.size }, 'collab join');
    });

    socket.on('collab:scene', (payload: ScenePayload = {}) => {
      const roomId = String(payload.room ?? '').trim();
      const room = rooms.get(roomId);
      if (!room || !joined.has(roomId)) return;
      if (payload.scene === undefined) return;

      room.scene = payload.scene;
      room.version = Math.max(room.version + 1, Number(payload.version) || 0);
      room.updatedAt = Date.now();

      socket.to(roomId).emit('collab:scene', {
        scene: room.scene,
        version: room.version,
        from: socket.id,
      });
    });

    socket.on('collab:cursor', (payload: CursorPayload = {}) => {
      const roomId = String(payload.room ?? '').trim();
      const room = rooms.get(roomId);
      const peer = room?.peers.get(socket.id);
      if (!room || !peer) return;

      const x = Number(payload.x);
      const y = Number(payload.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;

      peer.cursor = { x, y, floorId: payload.floorId, tool: payload.tool };
      socket.to(roomId).emit('collab:cursor', {
        id: socket.id,
        userId: peer.id,
        x,
        y,
        floorId: payload.floorId,
        tool: payload.tool,
      });
    });

    socket.on('collab:invite', (payload: InvitePayload = {}, ack?: (data: unknown) => void) => {
      const to = String(payload.to ?? '').trim();
      const roomId = String(payload.room ?? '').trim();
      if (!to || !roomId) {
        ack?.({ ok: false, error: 'A client and a room are required.' });
        return;
      }

      const targets = [...io.sockets.sockets.values()].filter((client) => client.data.userId === to);
      if (targets.length === 0) {
        ack?.({ ok: false, error: 'That client is not online.' });
        return;
      }

      const invite = {
        room: roomId,
        project: String(payload.project ?? 'A plan').slice(0, 80),
        from: String(payload.from ?? 'A designer').slice(0, 40),
        at: Date.now(),
      };
      for (const target of targets) target.emit('collab:invite', invite);
      ack?.({ ok: true, delivered: targets.length });
    });

    socket.on('disconnect', () => {
      for (const roomId of joined) {
        const room = rooms.get(roomId);
        if (!room) continue;
        room.peers.delete(socket.id);
        room.updatedAt = Date.now();
        socket.to(roomId).emit('collab:peers', peerList(room));
      }
    });
  });

  logger.info('collab relay attached at /collab');
}
