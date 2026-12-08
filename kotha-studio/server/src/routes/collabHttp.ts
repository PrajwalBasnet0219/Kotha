import { Router, type Request } from 'express';
import { User } from '../models';
import { CollabRoom } from '../models/CollabRoom';
import { StudioProject } from '../models/StudioProject';
import { authenticate } from '../middleware/auth';
import { collabLimiter } from '../middleware/rateLimit';
import { isOwner } from '../middleware/role';
import { asyncHandler, ok } from '../utils/http';
import { forbidden, notFound } from '../utils/errors';
import { emitSyncChanged } from '../realtime/syncEvents';
import { activeCollaboratorIds } from '../services/collaborators';

export const collabHttpRouter = Router();
collabHttpRouter.use(authenticate);
collabHttpRouter.use(collabLimiter);

const COLORS = ['#6f6f6f', '#8a8a8a', '#575757', '#a3a3a3', '#494949', '#7d7d7d'];
const PRESENCE_TTL_MS = 60_000;

type CollabUser = { userId: string; name: string; role: string; email: string };
type SharedPeer = {
  id: string;
  name: string;
  color: string;
  joinedAt: number;
  lastSeen: number;
  cursor?: { x: number; y: number; floorId?: string; tool?: string };
};
type ProjectShape = {
  projectId: string;
  ownerId: string;
  listing?: { status?: string } | null;
  collaborators?: string[];
  collaboratorExpiresAt?: Record<string, string | Date> | null;
  share?: { token?: string; expiresAt?: string; revoked?: boolean } | null;
};

function currentUser(req: Request): CollabUser {
  const user = req.user;
  if (!user) throw forbidden('Authentication required.');
  return {
    userId: String(user._id),
    name: user.name.slice(0, 40),
    role: user.role,
    email: user.email,
  };
}

function isAdmin(user: CollabUser): boolean {
  return user.role === 'admin' || isOwner(user.email);
}

function roomIdOf(req: Request): string {
  return String(req.params.roomId ?? '').trim().slice(0, 120);
}

function plainPeers(peers: SharedPeer[] | undefined): SharedPeer[] {
  return (peers ?? []).map((peer) => {
    const source = (peer as SharedPeer & { toObject?: () => SharedPeer }).toObject?.() ?? peer;
    return { ...source };
  });
}

function livePeers(peers: SharedPeer[] | undefined): SharedPeer[] {
  const cutoff = Date.now() - PRESENCE_TTL_MS;
  return plainPeers(peers).filter((peer) => Number(peer.lastSeen ?? 0) >= cutoff);
}

function peerList(peers: SharedPeer[] | undefined): Array<SharedPeer & { socketId: string }> {
  return livePeers(peers).map((peer) => ({ ...peer, socketId: peer.id }));
}

function roomResponse(room: InstanceType<typeof CollabRoom>, roomId: string, color?: string) {
  return {
    ok: true,
    room: roomId,
    color,
    version: room.version ?? 0,
    scene: room.scene ?? null,
    peers: peerList(room.peers as SharedPeer[] | undefined),
  };
}

async function findJoinableProject(user: CollabUser, projectId: string, shareToken = ''): Promise<ProjectShape | null> {
  if (!projectId) return null;
  const project = (await StudioProject.findOne({ projectId }).lean()) as ProjectShape | null;
  if (!project) return null;

  const mine = String(project.ownerId) === user.userId;
  if (mine || isAdmin(user)) return project;
  if (activeCollaboratorIds(project).includes(user.userId)) return project;
  if (project.listing?.status === 'published') return project;

  const share = project.share ?? null;
  const shareValid = Boolean(
    shareToken &&
      share?.token === shareToken &&
      !share.revoked &&
      share.expiresAt &&
      new Date(share.expiresAt).getTime() > Date.now(),
  );
  return shareValid ? project : null;
}

/** Owner, admin or invited collaborator: the only people whose edits are saved to the plan. */
async function canEditPlan(user: CollabUser, projectId: string): Promise<boolean> {
  const project = (await StudioProject.findOne({ projectId }).lean()) as ProjectShape | null;
  if (!project) return false;
  return (
    String(project.ownerId) === user.userId ||
    isAdmin(user) ||
    activeCollaboratorIds(project).includes(user.userId)
  );
}

async function requireRoom(roomId: string) {
  const room = await CollabRoom.findOne({ roomId });
  if (!room) throw notFound('That live room was not found.');
  return room;
}

async function requireMember(room: InstanceType<typeof CollabRoom>, user: CollabUser, shareToken = ''): Promise<void> {
  const members = (room.members ?? []).map(String);
  if (!members.includes(user.userId)) throw forbidden('You were not invited to this room.');

  // Re-validate current project access on every read/write; an invitation can
  // expire, be removed, or change while a room object is still in memory.
  const project = await findJoinableProject(user, room.projectId, shareToken);
  if (project) return;

  room.members = members.filter((id) => id !== user.userId);
  await room.save();
  throw forbidden('Your invitation has expired or was removed. Ask the owner to invite you again.');
}

/** Join or create a room. Body `project` is the StudioProject id. */
collabHttpRouter.post(
  '/rooms/:roomId/join',
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const roomId = roomIdOf(req);
    const projectId = String(req.body?.project ?? req.body?.projectId ?? roomId).trim().slice(0, 120);
    const shareToken = typeof req.body?.share === 'string' ? req.body.share.slice(0, 200) : '';
    if (!roomId || !projectId) return ok(res, { ok: false, error: 'A room and a project are required.' });

    let room = await CollabRoom.findOne({ roomId });
    if (!room) {
      const project = await findJoinableProject(user, projectId, shareToken);
      if (!project) return ok(res, { ok: false, error: 'You do not have access to this room.' });
      room = await CollabRoom.create({
        roomId,
        projectId,
        ownerId: String(project.ownerId),
        members: [user.userId],
        scene: null,
        version: 0,
        updatedAt: Date.now(),
        peers: [],
      });
    } else {
      const members = (room.members ?? []).map(String);
      if (!members.includes(user.userId)) {
        const project = await findJoinableProject(user, room.projectId, shareToken);
        if (!project && !isAdmin(user)) return ok(res, { ok: false, error: 'You were not invited to this room.' });
        room.members = [...members, user.userId];
      }
    }

    const peers = livePeers(room.peers as SharedPeer[] | undefined).filter((peer) => peer.id !== user.userId);
    const color = COLORS[peers.length % COLORS.length];
    peers.push({ id: user.userId, name: user.name, color, joinedAt: Date.now(), lastSeen: Date.now() });
    room.peers = peers as typeof room.peers;
    await room.save();

    return ok(res, roomResponse(room, roomId, color));
  }),
);

/** Poll shared scene + presence. `If-None-Match`-style version checks happen client-side. */
collabHttpRouter.get(
  '/rooms/:roomId',
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const room = await requireRoom(roomIdOf(req));
    await requireMember(room, user);
    const peers = livePeers(room.peers as SharedPeer[] | undefined);
    for (const peer of peers) {
      if (peer.id === user.userId) peer.lastSeen = Date.now();
    }
    room.peers = peers as typeof room.peers;
    await room.save();
    return ok(res, roomResponse(room, roomIdOf(req)));
  }),
);

/** Replace the latest scene. Single shared document; last completed write wins. */
collabHttpRouter.post(
  '/rooms/:roomId/scene',
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const roomId = roomIdOf(req);
    const room = await requireRoom(roomId);
    await requireMember(room, user);
    if (req.body?.scene === undefined) return ok(res, { ok: false, error: 'A scene is required.' });

    let serialized = '';
    try {
      serialized = JSON.stringify(req.body.scene);
    } catch {
      return ok(res, { ok: false, error: 'The scene must be JSON.' });
    }
    if (serialized.length > 4 * 1024 * 1024) return ok(res, { ok: false, error: 'The scene is too large.' });

    if (!(await canEditPlan(user, room.projectId))) {
      return ok(res, { ok: false, error: 'You can view this plan but not change it.' });
    }

    room.scene = req.body.scene;
    room.version = Math.max((room.version ?? 0) + 1, Number(req.body?.version) || 0);
    room.updatedAt = Date.now();

    // Write through, so the owner's next sync and the admin dashboard see the edit
    // even when nobody has the room open. Keep room + project scene timestamps
    // aligned; shared sync uses `scene.updatedAt` for conflict resolution.
    const stamp = new Date().toISOString();
    const scene = req.body.scene as { updatedAt?: unknown };
    if (scene && typeof scene === 'object') scene.updatedAt = stamp;
    room.scene = scene;
    await room.save();
    await StudioProject.updateOne({ projectId: room.projectId }, { $set: { blueprint: scene, updatedAt: stamp } });
    emitSyncChanged('projects', { projectId: room.projectId, actorId: user.userId });
    return ok(res, { ok: true, version: room.version, scene: room.scene });
  }),
);

/** Cursor position + tool; ephemeral presence, persisted briefly for cross-instance reads. */
collabHttpRouter.post(
  '/rooms/:roomId/cursor',
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const room = await requireRoom(roomIdOf(req));
    await requireMember(room, user);
    const x = Number(req.body?.x);
    const y = Number(req.body?.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return ok(res, { ok: false });

    const peers = livePeers(room.peers as SharedPeer[] | undefined);
    const peer = peers.find((entry) => entry.id === user.userId);
    if (peer) {
      peer.cursor = {
        x,
        y,
        floorId: typeof req.body?.floorId === 'string' ? req.body.floorId : undefined,
        tool: typeof req.body?.tool === 'string' ? req.body.tool : undefined,
      };
      peer.lastSeen = Date.now();
      room.peers = peers as typeof room.peers;
      await room.save();
    }
    return ok(res, { ok: Boolean(peer) });
  }),
);

/** Invite a real active account. Only the room owner or an admin can grant access. */
collabHttpRouter.post(
  '/rooms/:roomId/invite',
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const room = await requireRoom(roomIdOf(req));
    const members = (room.members ?? []).map(String);
    const to = String(req.body?.to ?? '').trim();
    if (!to) return ok(res, { ok: false, error: 'A client and a room are required.' });

    const ownerOrAdmin = String(room.ownerId) === user.userId || isAdmin(user);
    if (!members.includes(user.userId) || !ownerOrAdmin) {
      return ok(res, { ok: false, error: 'Only the plan owner can invite people to this room.' });
    }

    const target = await User.findOne({ _id: to, isActive: true }).lean().catch(() => null);
    if (!target) return ok(res, { ok: false, error: 'That account does not exist.' });
    const targetId = String(target._id);
    if (!members.includes(targetId)) room.members = [...members, targetId];
    await room.save();
    return ok(res, { ok: true, delivered: 0 });
  }),
);

/** Best-effort leave; membership is retained so an invited user can return. */
collabHttpRouter.post(
  '/rooms/:roomId/leave',
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const room = await CollabRoom.findOne({ roomId: roomIdOf(req) });
    if (!room) return ok(res, { ok: true });
    room.peers = (livePeers(room.peers as SharedPeer[] | undefined).filter((peer) => peer.id !== user.userId)) as typeof room.peers;
    await room.save();
    return ok(res, { ok: true });
  }),
);
