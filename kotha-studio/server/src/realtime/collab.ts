import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { corsOrigins } from '../config/env';
import { logger } from '../config/logger';
import { User } from '../models/User';
import { StudioProject } from '../models/StudioProject';
import { verifyAccessToken } from '../services/tokens';
import { isOwner } from '../middleware/role';
import { onSyncChanged } from './syncEvents';
import { activeCollaboratorIds } from '../services/collaborators';

/**
 * Co-op rooms for the blueprint editor.
 *
 * One room per plan. A room holds the latest scene and the people currently
 * in it. This Socket.IO transport keeps rooms in per-instance memory for a
 * long-running single-instance host. The Vercel/serverless transport in
 * `routes/collabHttp` uses shared MongoDB + HTTP polling instead; it never
 * relies on cross-request in-memory rooms.
 *
 * Access control: the socket handshake must carry a valid access token, and a
 * room can only be opened by the project owner (or an admin). Invited members
 * are added server-side by the owner, never because a client claimed an id.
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
  projectId: string;
  ownerId: string;
  members: Set<string>;
  scene: unknown;
  version: number;
  updatedAt: number;
  peers: Map<string, Peer>;
};

type JoinPayload = {
  room?: string;
  project?: string;
  share?: string;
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
};

const COLORS = ['#6f6f6f', '#8a8a8a', '#575757', '#a3a3a3', '#494949', '#7d7d7d'];

const rooms = new Map<string, Room>();

function peerList(room: Room) {
  return [...room.peers.entries()].map(([socketId, peer]) => ({ ...peer, socketId }));
}

function pruneRooms(): void {
  const now = Date.now();
  for (const [id, room] of rooms) {
    if (room.peers.size === 0 && now - room.updatedAt > 1000 * 60 * 60 * 6) rooms.delete(id);
  }
}

async function canOpenProject(
  userId: string,
  role: string,
  email: string,
  projectId: string,
  shareToken = '',
): Promise<StudioProjectDocLike | null> {
  if (!projectId) return null;
  const project = await StudioProject.findOne({ projectId }).lean();
  if (!project) return null;
  const isAdmin = role === 'admin' || isOwner(email);
  if (String(project.ownerId) === userId || isAdmin) return project as StudioProjectDocLike;
  if (activeCollaboratorIds(project as unknown as { collaborators?: string[]; collaboratorExpiresAt?: Record<string, string> }).includes(userId)) {
    return project as StudioProjectDocLike;
  }

  // Shared/published sheets can join; scene writes still require `members`.
  if ((project.listing as { status?: string } | null | undefined)?.status === 'published') return project as StudioProjectDocLike;
  const share = (project.share as { token?: string; expiresAt?: string; revoked?: boolean } | null | undefined) ?? null;
  const shareValid = Boolean(
    shareToken &&
      share?.token === shareToken &&
      !share.revoked &&
      share.expiresAt &&
      new Date(share.expiresAt).getTime() > Date.now(),
  );
  return shareValid ? (project as StudioProjectDocLike) : null;
}

type StudioProjectDocLike = {
  projectId: string;
  ownerId: string;
  listing?: { status?: string } | null;
  share?: { token?: string; expiresAt?: string; revoked?: boolean } | null;
};

export function attachCollab(server: HttpServer): void {
  const io = new Server(server, {
    path: '/collab',
    cors: { origin: corsOrigins, credentials: true },
    maxHttpBufferSize: 2 * 1024 * 1024,
  });

  // Authentication happens before any room event is accepted.
  io.use(async (socket, next) => {
    const token = typeof socket.handshake.auth?.token === 'string' ? socket.handshake.auth.token : '';
    if (!token) {
      next(new Error('Sign in to join a live room.'));
      return;
    }
    try {
      const claims = verifyAccessToken(token);
      const user = await User.findById(claims.sub).lean();
      if (!user || !user.isActive) {
        next(new Error('This account is not available.'));
        return;
      }
      socket.data.userId = String(user._id);
      socket.data.userName = user.name;
      socket.data.userRole = user.role;
      socket.data.userEmail = user.email;
      next();
    } catch {
      next(new Error('Your session has expired. Sign in again.'));
    }
  });

  const timer = setInterval(pruneRooms, 1000 * 60 * 10);
  timer.unref();

  // Send only invalidations. Every recipient re-reads its own authorized scope.
  onSyncChanged((event) => {
    io.emit('sync:changed', event);
  });

  io.on('connection', (socket) => {
    const joined = new Set<string>();
    const userId = String(socket.data.userId ?? '');
    const userName = String(socket.data.userName ?? 'Guest').slice(0, 40);
    const userRole = String(socket.data.userRole ?? 'client');
    const userEmail = String(socket.data.userEmail ?? '');

    // Kept for older clients; identity always comes from the verified token.
    socket.on('collab:identify', () => undefined);

    socket.on('collab:join', (payload: JoinPayload = {}, ack?: (data: unknown) => void) => {
      void (async () => {
        const roomId = String(payload.room ?? '').trim();
        const projectId = String(payload.project ?? roomId).trim();
        if (!roomId || !projectId) {
          ack?.({ ok: false, error: 'A room and a project are required.' });
          return;
        }

        let room = rooms.get(roomId);
        if (!room) {
          const project = await canOpenProject(userId, userRole, userEmail, projectId, payload.share ?? '');
          if (!project) {
            ack?.({ ok: false, error: 'You do not have access to this room.' });
            return;
          }
          room = {
            id: roomId,
            projectId,
            ownerId: String(project.ownerId),
            members: new Set([userId]),
            scene: null,
            version: 0,
            updatedAt: Date.now(),
            peers: new Map(),
          };
          rooms.set(roomId, room);
        } else if (!room.members.has(userId)) {
          const project = await canOpenProject(userId, userRole, userEmail, room.projectId, payload.share ?? '');
          if (!project) {
            ack?.({ ok: false, error: 'You were not invited to this room.' });
            return;
          }
          room.members.add(userId);
        }

        const color = COLORS[room.peers.size % COLORS.length];
        room.peers.set(socket.id, { id: userId, name: userName, color, joinedAt: Date.now() });
        joined.add(roomId);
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
      })().catch((err: unknown) => {
        logger.error({ err, room: roomIdOf(payload) }, 'collab join failed');
        ack?.({ ok: false, error: 'The room could not be opened.' });
      });
    });

    socket.on('collab:scene', (payload: ScenePayload = {}) => {
      const roomId = String(payload.room ?? '').trim();
      const room = rooms.get(roomId);
      if (!room || !joined.has(roomId) || !room.members.has(userId)) return;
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
      if (!room || !peer || !room.members.has(userId)) return;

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
      void (async () => {
        const to = String(payload.to ?? '').trim();
        const roomId = String(payload.room ?? '').trim();
        const room = rooms.get(roomId);
        if (!to || !room) {
          ack?.({ ok: false, error: 'A client and a room are required.' });
          return;
        }
        // Only a member of this room may invite, and only the owner/admin may
        // grant access to it.
        const ownerOrAdmin = room.ownerId === userId || userRole === 'admin' || isOwner(userEmail);
        if (!room.members.has(userId) || !ownerOrAdmin) {
          ack?.({ ok: false, error: 'Only the plan owner can invite people to this room.' });
          return;
        }

        const target = await User.findOne({ _id: to, isActive: true }).lean().catch(() => null);
        if (!target) {
          ack?.({ ok: false, error: 'That account does not exist.' });
          return;
        }

        room.members.add(String(target._id));
        const targets = [...io.sockets.sockets.values()].filter((client) => client.data.userId === to);
        const invite = {
          room: roomId,
          project: String(room.projectId).slice(0, 80),
          from: userName.slice(0, 40),
          at: Date.now(),
        };
        for (const client of targets) client.emit('collab:invite', invite);
        ack?.({ ok: true, delivered: targets.length });
      })().catch((err: unknown) => {
        logger.error({ err }, 'collab invite failed');
        ack?.({ ok: false, error: 'The invite could not be sent.' });
      });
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

function roomIdOf(payload: JoinPayload): string {
  return String(payload.room ?? '').slice(0, 80);
}
