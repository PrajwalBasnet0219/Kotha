import { Router } from 'express';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { StudioActivity, StudioProject, StudioProjectTombstone, User } from '../models';
import { optionalAuth, authenticate } from '../middleware/auth';
import { adminOnly, isOwner } from '../middleware/role';
import { inviteLimiter, syncLimiter } from '../middleware/rateLimit';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { sendPlanInviteEmail } from '../services/mail';
import { validate } from '../middleware/validate';
import { emitSyncChanged } from '../realtime/syncEvents';
import { activeCollaboratorIds, COLLABORATOR_INVITE_TTL_MS, collaboratorExpiresAt } from '../services/collaborators';
import { hasPaidPlan, paidPlanIds } from '../services/purchases';
import { asyncHandler, ok } from '../utils/http';
import { forbidden, notFound, unauthorized } from '../utils/errors';

export const studioRouter = Router();

/** Server admin check: real admins plus the studio owner address. */
function isAdminUser(user: { role?: string; email?: string } | undefined): boolean {
  if (!user) return false;
  return user.role === 'admin' || isOwner(user.email);
}

type StudioProjectInput = {
  id?: string;
  projectId?: string;
  name?: string;
  owner?: string;
  ownerId?: string;
  status?: string;
  lifecycle?: string;
  rooms?: number;
  area?: number;
  updatedAt?: string;
  createdAt?: string;
  likes?: string[];
  listing?: { price?: number; status?: string; note?: string; pricingNote?: string; suggestedPrice?: number } | null;
  reviews?: z.infer<typeof reviewSchema>[];
  publishedAt?: string;
  copiedFrom?: { projectId: string; owner: string } | null;
  blueprint?: Record<string, unknown>;
};

const listingSchema = z
  .object({
    price: z.coerce.number().min(0).default(0),
    status: z.enum(['pending', 'published', 'rejected']).default('pending'),
    note: z.string().max(500).nullish().default(''),
    /** Admin pricing guidance, visible to the plan owner. */
    pricingNote: z.string().max(500).nullish().default(''),
    suggestedPrice: z.coerce.number().min(0).optional(),
  })
  .nullable()
  .optional();

const reviewSchema = z.object({
  id: z.string().min(1).max(120).nullish(),
  actor: z.string().trim().max(80).nullish(),
  action: z.string().trim().min(1).max(300),
  // Legacy rows carry note: null (written before this schema existed);
  // accept and normalize instead of rejecting the whole sync forever.
  note: z.string().max(2000).nullish(),
  at: z.string().max(40).nullish(),
});

const MAX_BLUEPRINT_BYTES = 2 * 1024 * 1024;

const finiteNumber = z.number().finite();
const pointSchema = z.object({ x: finiteNumber, y: finiteNumber }).passthrough();
const idSchema = z.string().min(1).max(120);
const wallSchema = z
  .object({
    id: idSchema,
    a: pointSchema,
    b: pointSchema,
    thickness: finiteNumber.nonnegative(),
    curve: pointSchema.optional(),
  })
  .passthrough();
const openingSchema = z
  .object({
    id: idSchema,
    wallId: idSchema,
    kind: z.enum(['door', 'window']),
    offset: finiteNumber.nonnegative(),
    width: finiteNumber.positive(),
    height: finiteNumber.positive(),
    sill: finiteNumber.nonnegative(),
    swing: z.union([z.literal(1), z.literal(-1)]),
    style: z
      .enum(['single', 'double', 'sliding', 'folding', 'pocket', 'opening', 'fixed', 'casement', 'bay', 'arched'])
      .optional(),
    panels: finiteNumber.int().positive().optional(),
  })
  .passthrough();
const roomSchema = z
  .object({
    id: idSchema,
    name: z.string().max(120),
    kind: z.enum(['room', 'stair', 'balcony']),
    points: z.array(pointSchema),
    wallColor: z.string().max(80).optional(),
    floorColor: z.string().max(80).optional(),
    hatch: z.boolean().optional(),
  })
  .passthrough();
const furnitureSchema = z
  .object({
    id: idSchema,
    productId: z.string().max(120),
    name: z.string().max(120),
    category: z.string().max(120),
    x: finiteNumber,
    y: finiteNumber,
    z: finiteNumber.optional(),
    w: finiteNumber,
    d: finiteNumber,
    h: finiteNumber,
    rotation: finiteNumber,
  })
  .passthrough();
const noteSchema = z.object({ id: idSchema, x: finiteNumber, y: finiteNumber, text: z.string().max(10_000) }).passthrough();
const sketchSchema = z.object({ id: idSchema, points: z.array(pointSchema) }).passthrough();
const humanSchema = z
  .object({ id: idSchema, x: finiteNumber, y: finiteNumber, height: finiteNumber, rotation: finiteNumber })
  .passthrough();
const roofSchema = z
  .object({
    type: z.enum(['flat', 'shed', 'gable', 'hip', 'custom']),
    pitch: finiteNumber,
    overhang: finiteNumber,
    ridge: finiteNumber.optional(),
    lift: finiteNumber.optional(),
    /** Include balcony rooms in roof footprint; default true. */
    includeBalcony: z.boolean().optional(),
  })
  .passthrough();
const floorSchema = z
  .object({
    id: idSchema,
    name: z.string().max(120),
    wallColor: z.string().max(80).optional(),
    floorColor: z.string().max(80).optional(),
    roof: roofSchema.optional(),
    walls: z.array(wallSchema),
    openings: z.array(openingSchema),
    rooms: z.array(roomSchema),
    furniture: z.array(furnitureSchema),
    notes: z.array(noteSchema).optional(),
    sketches: z.array(sketchSchema).optional(),
    humans: z.array(humanSchema).optional(),
  })
  .passthrough();

/** Full BlueprintDoc shape, plus a hard serialized UTF-8 byte cap. */
const blueprintSchema = z
  .object({
    version: z.literal(1),
    projectId: idSchema,
    name: z.string().max(120),
    wallHeight: finiteNumber.positive(),
    ghostOpacity: finiteNumber.min(0).max(1).optional(),
    updatedAt: z.string().max(40),
    floors: z.array(floorSchema),
  })
  .passthrough()
  .refine((value) => {
    try {
      return Buffer.byteLength(JSON.stringify(value), 'utf8') <= MAX_BLUEPRINT_BYTES;
    } catch {
      return false;
    }
  }, { message: 'The drawing is larger than the size limit.' });

const projectSchema = z.object({
  id: z.string().min(1).max(120).optional(),
  projectId: z.string().min(1).max(120).optional(),
  name: z.string().trim().min(1).max(120).default('Untitled plan'),
  owner: z.string().trim().min(1).max(80).optional(),
  ownerId: z.string().trim().max(120).optional(),
  status: z.string().max(40).optional(),
  lifecycle: z.string().max(40).optional(),
  rooms: z.coerce.number().min(0).default(0),
  area: z.coerce.number().min(0).default(0),
  updatedAt: z.string().optional(),
  createdAt: z.string().optional(),
  likes: z.array(z.string().max(120)).max(500).optional().default([]),
  listing: listingSchema,
  reviews: z.array(reviewSchema).max(100).optional().default([]),
  publishedAt: z.string().optional(),
  copiedFrom: z
    .object({ projectId: z.string().max(120), owner: z.string().max(80) })
    .nullable()
    .optional(),
  blueprint: blueprintSchema.optional(),
});

const syncSchema = z.object({
  projects: z.array(projectSchema).max(200).default([]),
  activity: z
    .array(
      z.object({
        id: z.string().min(1).max(120),
        actor: z.string().trim().min(1).max(80),
        action: z.string().trim().min(1).max(500),
        at: z.string().optional(),
        actorId: z.string().max(120).optional(),
      }),
    )
    .max(500)
    .default([]),
});

function isPublished(doc: { status?: string; listing?: { status?: string } | null }): boolean {
  return doc.status === 'ready' || doc.listing?.status === 'published';
}

function serialize(
  doc: Record<string, unknown>,
  includePrivate = false,
): Record<string, unknown> {
  const id = String(doc.projectId ?? doc.id ?? '');
  const ownerId = String(doc.ownerId ?? '');
  const owner = String(doc.owner ?? '');
  const listing =
    (doc.listing as { price?: number; status?: string; note?: string; pricingNote?: string; suggestedPrice?: number } | null | undefined) ??
    null;
  return {
    id,
    name: String(doc.name ?? 'Untitled plan'),
    owner,
    ownerId,
    status: String(doc.status ?? 'draft'),
    lifecycle: doc.lifecycle ? String(doc.lifecycle) : undefined,
    rooms: Number(doc.rooms ?? 0),
    area: Number(doc.area ?? 0),
    updatedAt: String(doc.updatedAt ?? new Date().toISOString()),
    createdAt: doc.createdAt ? String(doc.createdAt) : undefined,
    likes: Array.isArray(doc.likes) ? doc.likes.map(String) : [],
    listing: listing
      ? {
          price: Number(listing.price ?? 0),
          status: listing.status ?? 'pending',
          note: listing.note ?? '',
          pricingNote: listing.pricingNote ?? '',
          suggestedPrice: listing.suggestedPrice ?? undefined,
        }
      : undefined,
    reviews: includePrivate && Array.isArray(doc.reviews) ? doc.reviews : [],
    share: includePrivate ? (doc.share ?? undefined) : undefined,
    blueprint: includePrivate ? (doc.blueprint ?? undefined) : undefined,
    publishedAt: doc.publishedAt ? String(doc.publishedAt) : undefined,
    copiedFrom: doc.copiedFrom ?? undefined,
    remoteOnly: includePrivate ? undefined : true,
  };
}

function cleanListing(
  input: StudioProjectInput['listing'],
  current?: { price?: number; status?: string; note?: string; pricingNote?: string; suggestedPrice?: number } | null,
) {
  if (input === undefined) return current ?? null;
  if (input === null) return null;
  return {
    price: Math.max(0, Number(input.price ?? current?.price ?? 0)),
    status: input.status === 'published' || input.status === 'rejected' ? input.status : 'pending',
    note: (input.note ?? current?.note ?? '').slice(0, 500),
    pricingNote: (input.pricingNote ?? current?.pricingNote ?? '').slice(0, 500),
    suggestedPrice:
      input.suggestedPrice === undefined
        ? current?.suggestedPrice
        : Math.max(0, Number(input.suggestedPrice)),
  };
}

/** A low-detail sheet for the public shelf: enough to draw a thumbnail. */
function previewBlueprint(raw: unknown): Record<string, unknown> | null {
  const doc = raw as { floors?: unknown[] } | null;
  if (!doc || typeof doc !== 'object' || !Array.isArray(doc.floors)) return null;
  const floors = doc.floors.map((entry) => {
    const floor = entry as Record<string, unknown>;
    return {
      id: floor.id,
      name: floor.name,
      wallColor: floor.wallColor,
      floorColor: floor.floorColor,
      roof: floor.roof,
      walls: floor.walls ?? [],
      openings: floor.openings ?? [],
      rooms: floor.rooms ?? [],
      // Furniture, notes, sketches and human figures are the paid content.
      furniture: [],
      notes: [],
      sketches: [],
      humans: [],
    };
  });
  return { ...(doc as Record<string, unknown>), floors };
}

async function publishedProjects(): Promise<Record<string, unknown>[]> {
  const docs = await StudioProject.find({ 'listing.status': 'published' })
    .sort({ updatedAt: -1 })
    .lean();
  return docs.map((doc) => {
    const serialized = serialize(doc as unknown as Record<string, unknown>, false);
    // The public shelf gets a drawing preview only; the full sheet needs a
    // paid purchase (see GET /plans/:id). Share tokens + review log stay private.
    return {
      ...serialized,
      blueprint: previewBlueprint((doc as unknown as { blueprint?: unknown }).blueprint) ?? undefined,
      preview: true,
    };
  });
}

async function syncPayload(
  reqUser: { _id?: unknown; name?: string; role?: string; email?: string } | undefined,
  scopeAdmin = false,
) {
  const userId = String(reqUser?._id ?? '');
  const isAdmin = scopeAdmin || isAdminUser(reqUser);
  const projectsQuery = isAdmin
    ? {}
    : { $or: [{ ownerId: userId }, { collaborators: userId }, { 'listing.status': 'published' }] };
  const rawProjectDocs = await StudioProject.find(projectsQuery).sort({ updatedAt: -1 }).lean();
  const projectDocs = rawProjectDocs.filter((doc) => {
    if (isAdmin) return true;
    const mine = String(doc.ownerId ?? '') === userId;
    return (
      mine ||
      (userId && activeCollaboratorIds(doc as unknown as { collaborators?: string[]; collaboratorExpiresAt?: Record<string, string> }).includes(userId)) ||
      doc.listing?.status === 'published'
    );
  });
  const purchased = await paidPlanIds(userId, projectDocs.map((doc) => String(doc.projectId ?? ''))).catch(
    () => new Set<string>(),
  );
  const projects = projectDocs.map((doc) => {
    const projectId = String(doc.projectId ?? '');
    const mine = String(doc.ownerId ?? '') === userId;
    const invited = Boolean(userId && activeCollaboratorIds(doc as unknown as { collaborators?: string[]; collaboratorExpiresAt?: Record<string, string> }).includes(userId));
    const owns = purchased.has(projectId);
    const canReadFull = isAdmin || mine || invited || owns;
    const shaped = serialize(doc as unknown as Record<string, unknown>, canReadFull);
    shaped.preview = !canReadFull;
    if (!canReadFull) {
      shaped.blueprint = previewBlueprint((doc as unknown as { blueprint?: unknown }).blueprint) ?? undefined;
    }
    shaped.invited = invited;
    shaped.invitedExpiresAt = invited ? collaboratorExpiresAt(doc as unknown as { collaboratorExpiresAt?: Record<string, string> }, userId) : undefined;
    // Invited collaborators see the plan as someone else's: edits go through the live room.
    if (!mine && !isAdmin) shaped.remoteOnly = true;
    return shaped;
  });

  const activityDocs = isAdmin
    ? await StudioActivity.find({}).sort({ at: -1 }).limit(500).lean()
    : await StudioActivity.find({ actorId: userId }).sort({ at: -1 }).limit(60).lean();
  const activity = activityDocs.map((entry) => ({
    id: String(entry.activityId),
    actor: entry.actor,
    action: entry.action,
    at: entry.at,
  }));

  const owners = [...new Set(projectDocs.map((doc) => String(doc.ownerId ?? '')).filter(Boolean))];
  const userDocs = owners.length ? await User.find({ _id: { $in: owners } }).lean().catch(() => []) : [];
  const users = userDocs.map((user) => ({
    id: String(user._id),
    name: user.name,
    // Email is private: the requester sees their own address, admins see all.
    email: isAdmin || String(user._id) === userId ? user.email : '',
    role: user.role,
    source: user.source,
    createdAt: (user as unknown as { createdAt?: Date }).createdAt?.toISOString?.() ?? new Date(0).toISOString(),
    profile: (user as unknown as { profile?: unknown }).profile ?? {},
  }));

  return { projects, activity, users, role: reqUser?.role ?? 'client', userId };
}

/** Public market listings. No private share tokens or owner email leave the server. */
studioRouter.get(
  '/market',
  asyncHandler(async (_req, res) => {
    const projects = await publishedProjects();
    const ownerIds = [...new Set(projects.map((project) => String(project.ownerId ?? '')).filter(Boolean))];
    let ownerIdsObjects: unknown[] = [];
    try {
      ownerIdsObjects = ownerIds;
      const { Types } = await import('mongoose');
      ownerIdsObjects = ownerIds.filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id));
    } catch {
      /* profile lookup is best-effort */
    }
    const owners = ownerIdsObjects.length
      ? await User.find({ _id: { $in: ownerIdsObjects } }).lean()
      : [];
    const users = owners.map((user) => ({
      id: String(user._id),
      name: user.name,
      role: user.role,
      source: user.source,
      createdAt: (user as unknown as { createdAt?: Date }).createdAt?.toISOString?.() ?? new Date(0).toISOString(),
      profile: (user as unknown as { profile?: unknown }).profile ?? {},
    }));
    return ok(res, { projects, users });
  }),
);

/** Exact-email recipient lookup for live invites; returns no directory listing. */
studioRouter.post(
  '/find-person',
  authenticate,
  validate({ body: z.object({ email: z.string().trim().email().max(180) }) }),
  asyncHandler(async (req, res) => {
    const email = (req.validated?.body as { email: string }).email.trim().toLowerCase();
    const user = await User.findOne({ email, isActive: true }).lean();
    if (!user) return ok(res, { user: null });
    return ok(res, { user: { id: String(user._id), name: user.name, role: user.role } });
  }),
);

/** Public profile: only accounts that are active; email is self/admin only. */
studioRouter.get(
  '/people/:id',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    let user = null;
    try {
      const { Types } = await import('mongoose');
      if (Types.ObjectId.isValid(id)) user = await User.findOne({ _id: id, isActive: true }).lean();
    } catch {
      /* invalid id simply means no match */
    }
    if (!user) return ok(res, { user: null });
    const canSeeEmail = Boolean(
      req.user && (String(req.user._id) === String(user._id) || isAdminUser(req.user)),
    );
    return ok(res, {
      user: {
        id: String(user._id),
        name: user.name,
        email: canSeeEmail ? user.email : '',
        role: user.role,
        source: user.source,
        createdAt: (user as unknown as { createdAt?: Date }).createdAt?.toISOString?.() ?? new Date(0).toISOString(),
        profile: (user as unknown as { profile?: unknown }).profile ?? {},
      },
    });
  }),
);

studioRouter.get(
  '/sync',
  authenticate,
  asyncHandler(async (req, res) => {
    const payload = await syncPayload(req.user, isAdminUser(req.user));
    // Conditional re-sync: unchanged polls cost a 304, not a full project +
    // activity + profile download. ETags are private per authorized view.
    const etag = `"${createHash('sha256').update(JSON.stringify(payload)).digest('hex').slice(0, 32)}"`;
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', 'private, no-cache');
    res.setHeader('Vary', 'Authorization');
    const offered = (req.header('if-none-match') ?? '').split(',').map((value) => value.trim());
    if (offered.includes(etag)) return res.status(304).end();
    return ok(res, payload);
  }),
);

studioRouter.post(
  '/sync',
  authenticate,
  syncLimiter,
  validate({ body: syncSchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw unauthorized();
    const userId = String(req.user._id);
    const userName = req.user.name;
    const isAdmin = isAdminUser(req.user);
    const body = req.validated?.body as z.infer<typeof syncSchema>;
    const now = new Date().toISOString();

    const removedTombstones = await StudioProjectTombstone.find({}).lean().catch(() => [] as unknown[]);
    const removedIds = new Set(
      (removedTombstones as Array<{ projectId?: string }>).map((entry) => entry.projectId ?? '').filter(Boolean),
    );

    // Per-project isolation: one bad record must not abort the remaining
    // projects (or the activity writes). Failures are counted and reported
    // back so the client keeps retrying only what did not land.
    let syncFailures = 0;
    for (const incoming of body.projects as StudioProjectInput[]) {
      try {
      const projectId = String(incoming.id ?? incoming.projectId ?? '').trim();
      if (!projectId) continue;
      if (removedIds.has(projectId)) continue; // a removal tombstone keeps a deleted plan from coming back
      const ownerId = String(incoming.ownerId ?? '');
      const owner = incoming.owner ?? userName;
      if (!isAdmin && ownerId && ownerId !== userId) continue;
      const actualOwnerId = isAdmin && ownerId ? ownerId : userId;
      const actualOwner = isAdmin && owner ? owner : userName;

      const existing = await StudioProject.findOne({ projectId }).lean();
      // Never let one account overwrite another account's sheet.
      if (existing && String(existing.ownerId) !== actualOwnerId && !isAdmin) continue;

      const requestedListing = incoming.listing;
      let safeListing = requestedListing;
      if (requestedListing && requestedListing !== null && !isAdmin) {
        // Dev tools / crafted sync can't skip admin review: a non-admin can
        // only submit pending listings or re-send what's already set; only an
        // admin can move listing status to `published` or `rejected`.
        const currentListing = (existing?.listing as { status?: string } | null)?.status ?? 'pending';
        const requestedStatus = requestedListing.status;
        safeListing = {
          ...requestedListing,
          status:
            requestedStatus === 'published' || requestedStatus === 'rejected'
              ? currentListing === requestedStatus
                ? requestedStatus
                : currentListing
              : requestedStatus,
        };
        // A live price is admin-owned: an owner cannot raise it after review.
        const live = existing?.listing as { status?: string; price?: number } | null | undefined;
        if (live?.status === 'published') {
          safeListing = { ...safeListing, price: Number(live.price ?? 0) };
        }
      }

      // Last-write-wins on metadata. A background sync from a second device,
      // or an admin holding a stale cached copy, must never revert a newer
      // rename, lifecycle move, or market approval that another account saved.
      const incomingMs = incoming.updatedAt ? Date.parse(incoming.updatedAt) : NaN;
      const existingMs = existing?.updatedAt ? Date.parse(existing.updatedAt) : NaN;
      const stale =
        Boolean(existing) &&
        (!Number.isFinite(incomingMs) || (Number.isFinite(existingMs) && incomingMs < existingMs));

      const requestedLifecycle = incoming.lifecycle || (existing?.lifecycle as string | undefined) || 'draft';
      const existingLifecycle = (existing?.lifecycle as string | undefined) || 'draft';
      let safeLifecycle = requestedLifecycle;
      if (!isAdmin) {
        if (requestedLifecycle === 'published' || requestedLifecycle === 'approved') {
          safeLifecycle = existingLifecycle;
        }
        // A plan cannot enter review without a real guide price.
        const reviewStates = ['submitted', 'in-review', 'approved', 'published'];
        const knownPrice = Number(
          (requestedListing as { price?: number } | null | undefined)?.price ??
            (existing?.listing as { price?: number } | null | undefined)?.price ??
            0,
        );
        if (reviewStates.includes(requestedLifecycle) && !(knownPrice > 0)) {
          safeLifecycle = existingLifecycle;
        }
      }

      // The review log is merged by id, never replaced: a stale local copy
      // cannot drop an approval, a rejection, or an owner sign-off.
      const reviewMap = new Map<string, Record<string, unknown>>();
      for (const rawEntry of (existing?.reviews ?? []) as Array<Record<string, unknown>>) {
        const key = String(rawEntry.id ?? '');
        if (!key) continue;
        // Normalize legacy rows: a null note must not round-trip back out.
        const { note, ...rest } = rawEntry;
        reviewMap.set(key, note ? { ...rest, note: String(note).slice(0, 2000) } : rest);
      }
      for (const entry of (incoming.reviews ?? []).slice(0, 100)) {
        const id = entry.id || `rev_${randomBytes(6).toString('hex')}`;
        // Reviews are append-only: an id the server already knows keeps its
        // stored actor/action/time. Rewriting actor to the syncing session
        // user would turn an admin's approval into the owner's entry.
        if (reviewMap.has(id)) continue;
        reviewMap.set(id, {
          id,
          actor: entry.actor?.slice(0, 80) || userName,
          action: entry.action.slice(0, 300),
          ...(entry.note ? { note: String(entry.note).slice(0, 2000) } : {}),
          at: entry.at || now,
        });
      }
      const reviews = [...reviewMap.values()]
        .sort((a, b) => new Date(String(b.at ?? 0)).getTime() - new Date(String(a.at ?? 0)).getTime())
        .slice(0, 100);

      const update: Record<string, unknown> = {
        projectId,
        // Likes change only through POST /plans/:id/like, so a stale sync
        // cannot drop somebody else's like.
        likes: existing?.likes ?? incoming.likes ?? [],
        reviews,
        // Share tokens are issued only by POST /plans/:id/share. A sync can
        // never mint a public link.
        share: existing?.share ?? null,
      };

      // A stale incoming record still gets its newer drawing merged below, but
      // it is not allowed to touch names, wording, status, lifecycle, listing,
      // ownership, or timestamps.
      if (!stale) {
        update.ownerId = actualOwnerId;
        update.owner = actualOwner;
        update.name = incoming.name?.trim() || existing?.name || 'Untitled plan';
        update.status = incoming.status || existing?.status || 'draft';
        update.lifecycle = safeLifecycle;
        update.rooms = Math.max(0, Number(incoming.rooms ?? existing?.rooms ?? 0));
        update.area = Math.max(0, Number(incoming.area ?? existing?.area ?? 0));
        update.updatedAt = incoming.updatedAt || existing?.updatedAt || now;
        update.createdAt = incoming.createdAt || existing?.createdAt || now;
        update.listing = cleanListing(
          safeListing,
          existing?.listing as { price?: number; status?: string; note?: string } | null | undefined,
        );
        update.publishedAt = incoming.publishedAt ?? existing?.publishedAt ?? '';
        update.copiedFrom = incoming.copiedFrom ?? existing?.copiedFrom ?? null;
      }
      // Keep an existing drawing when this sync only changes metadata.
      if (incoming.blueprint !== undefined && incoming.blueprint !== null) {
        // Conflict resolution: never let a stale cached copy overwrite a
        // newer blueprint that another account already saved. Newest wins.
        const incomingDoc = incoming.blueprint as { updatedAt?: string };
        const existingDoc = (existing as { blueprint?: { updatedAt?: string } } | null)?.blueprint ?? null;
        const incomingTime = incomingDoc.updatedAt ? Date.parse(incomingDoc.updatedAt) : NaN;
        const existingTime = existingDoc?.updatedAt ? Date.parse(existingDoc.updatedAt) : -Infinity;
        if (!existingDoc || (Number.isFinite(incomingTime) && incomingTime >= existingTime)) {
          update.blueprint = incoming.blueprint;
        }
      }

      await StudioProject.updateOne({ projectId }, { $set: update }, { upsert: true });
      } catch (err) {
        syncFailures += 1;
        logger.error({ err, projectId: String(incoming.id ?? incoming.projectId ?? '') }, 'studio sync skipped one project');
      }
    }

    for (const entry of body.activity ?? []) {
      const at = entry.at || now;
      await StudioActivity.updateOne(
        { activityId: entry.id },
        {
          $setOnInsert: {
            activityId: entry.id,
            // Actor identity comes from the session, never from the payload.
            actor: userName,
            actorId: userId,
            action: entry.action,
            at,
          },
        },
        { upsert: true },
      );
    }

    if (body.projects.length) emitSyncChanged('projects', { actorId: userId });
    if (body.activity.length) emitSyncChanged('activity', { actorId: userId });

    const payload = await syncPayload(req.user, isAdmin);
    return ok(res, syncFailures ? { ...payload, syncWarnings: syncFailures } : payload);
  }),
);

/** Owner/admin only: issue a fresh, server-generated read-only share token. */
studioRouter.post(
  '/plans/:projectId/share',
  authenticate,
  validate({ body: z.object({ days: z.coerce.number().int().min(1).max(30).default(7) }) }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw unauthorized();
    const projectId = req.params.projectId;
    const { days } = req.validated?.body as { days: number };
    const doc = await StudioProject.findOne({ projectId });
    if (!doc) return ok(res, { share: null });
    if (String(doc.ownerId) !== String(req.user._id) && !isAdminUser(req.user)) {
      throw forbidden('You cannot share this sheet.');
    }
    const now = Date.now();
    const share = {
      token: randomBytes(24).toString('hex'),
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + days * 86_400_000).toISOString(),
      revoked: false,
    };
    doc.share = share;
    await doc.save();
    emitSyncChanged('projects', { projectId, actorId: String(req.user._id) });
    return ok(res, { share });
  }),
);

/** Owner/admin: invite an existing account by email to edit this plan. */
studioRouter.post(
  '/plans/:projectId/invites',
  authenticate,
  inviteLimiter,
  validate({ body: z.object({ email: z.string().trim().email().max(180) }) }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw unauthorized();
    const doc = await StudioProject.findOne({ projectId: req.params.projectId });
    if (!doc) throw notFound('That plan is not saved to the studio yet.');
    if (String(doc.ownerId) !== String(req.user._id) && !isAdminUser(req.user)) {
      throw forbidden('Only the plan owner can invite people.');
    }
    const email = (req.validated?.body as { email: string }).email.trim().toLowerCase();
    const target = await User.findOne({ email, isActive: true }).lean();
    if (!target) return ok(res, { invited: false, reason: 'no-account' });
    const targetId = String(target._id);
    if (targetId === String(doc.ownerId)) return ok(res, { invited: false, reason: 'owner' });

    // Re-inviting an expired (or active) collaborator refreshes their 29-day
    // expiry. Expired ids are pruned; active invitations are not permanent.
    const activeIds = activeCollaboratorIds(doc as unknown as { collaborators?: string[]; collaboratorExpiresAt?: Record<string, string> });
    const already = activeIds.includes(targetId);
    const expiresAt = new Date(Date.now() + COLLABORATOR_INVITE_TTL_MS).toISOString();
    const expirations = { ...((doc.collaboratorExpiresAt ?? {}) as Record<string, string>) };
    doc.collaborators = [...activeIds.filter((id) => id !== targetId), targetId];
    doc.collaboratorExpiresAt = { ...expirations, [targetId]: expiresAt };
    await doc.save();
    let emailed = false;
    try {
      emailed = await sendPlanInviteEmail({
        to: target.email,
        inviterName: req.user.name,
        planName: doc.name,
        link: `${env.CLIENT_URL.replace(/\/$/, '')}/plan/${encodeURIComponent(doc.projectId)}`,
        expiresAt,
      });
    } catch (err) {
      emailed = false;
      logger.error({ err: err instanceof Error ? err.message : String(err) }, 'plan invite email failed');
    }
    emitSyncChanged('projects', { projectId: doc.projectId, actorId: String(req.user._id) });
    return ok(res, {
      invited: true,
      emailed,
      already,
      expiresAt,
      person: { id: targetId, name: target.name, email: target.email, expiresAt },
    });
  }),
);

/** Owner/admin: list who was invited to a plan. */
studioRouter.get(
  '/plans/:projectId/invites',
  authenticate,
  asyncHandler(async (req, res) => {
    if (!req.user) throw unauthorized();
    const doc = await StudioProject.findOne({ projectId: req.params.projectId }).lean();
    if (!doc) return ok(res, { people: [] });
    if (String(doc.ownerId) !== String(req.user._id) && !isAdminUser(req.user)) {
      throw forbidden('Only the plan owner can see invitations.');
    }
    const ids = activeCollaboratorIds(doc as unknown as { collaborators?: string[]; collaboratorExpiresAt?: Record<string, string> })
      .filter((id) => /^[a-f0-9]{24}$/i.test(id));
    const users = ids.length ? await User.find({ _id: { $in: ids } }).lean() : [];
    return ok(res, {
      people: users.map((u) => ({
        id: String(u._id),
        name: u.name,
        email: u.email,
        expiresAt: collaboratorExpiresAt(doc as unknown as { collaboratorExpiresAt?: Record<string, string> }, String(u._id)),
      })),
    });
  }),
);

/** Owner/admin or the invited account itself: remove an invitation. */
studioRouter.delete(
  '/plans/:projectId/invites/:userId',
  authenticate,
  asyncHandler(async (req, res) => {
    if (!req.user) throw unauthorized();
    const doc = await StudioProject.findOne({ projectId: req.params.projectId });
    if (!doc) return ok(res, { removed: false });
    const removingSelf = req.params.userId === String(req.user._id);
    const isOwnerOrAdmin = String(doc.ownerId) === String(req.user._id) || isAdminUser(req.user);
    if (!isOwnerOrAdmin && !removingSelf) {
      throw forbidden('Only the plan owner can change invitations; invited people can remove themselves.');
    }
    doc.collaborators = (doc.collaborators ?? []).filter((id) => id !== req.params.userId);
    const expirations = { ...((doc.collaboratorExpiresAt ?? {}) as Record<string, string>) };
    delete expirations[req.params.userId];
    doc.collaboratorExpiresAt = expirations;
    await doc.save();
    emitSyncChanged('projects', { projectId: doc.projectId, actorId: String(req.user._id) });
    return ok(res, { removed: true });
  }),
);

/** Owner/admin only: kill an existing share link immediately. */
studioRouter.post(
  '/plans/:projectId/share/revoke',
  authenticate,
  asyncHandler(async (req, res) => {
    if (!req.user) throw unauthorized();
    const projectId = req.params.projectId;
    const doc = await StudioProject.findOne({ projectId });
    if (!doc) return ok(res, { revoked: false });
    if (String(doc.ownerId) !== String(req.user._id) && !isAdminUser(req.user)) {
      throw forbidden('You cannot change this sheet.');
    }
    const share = doc.share as { token?: string; createdAt?: string; expiresAt?: string } | null;
    doc.share = share ? { ...share, revoked: true } : null;
    await doc.save();
    emitSyncChanged('projects', { projectId, actorId: String(req.user._id) });
    return ok(res, { revoked: true });
  }),
);

studioRouter.get(
  '/plans/:projectId',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const projectId = req.params.projectId;
    const doc = await StudioProject.findOne({ projectId }).lean();
    if (!doc) return ok(res, { project: null });

    const userId = String(req.user?._id ?? '');
    const isAdmin = isAdminUser(req.user);
    const mine = Boolean(userId && String(doc.ownerId) === userId);
    const queryToken = typeof req.query.share === 'string' ? req.query.share : '';
    const share = doc.share as { token?: string; expiresAt?: string; revoked?: boolean } | null;
    const shareValid = Boolean(
      queryToken && share?.token === queryToken && !share.revoked && share.expiresAt && new Date(share.expiresAt).getTime() > Date.now(),
    );
    const onMarket = doc.listing?.status === 'published';
    const invited = Boolean(userId && activeCollaboratorIds(doc as unknown as { collaborators?: string[]; collaboratorExpiresAt?: Record<string, string> }).includes(userId));
    // A paid licence outlives the listing: unpublishing must not revoke it.
    const purchased = Boolean(userId && (await hasPaidPlan(userId, projectId)));
    if (!mine && !isAdmin && !invited && !shareValid && !onMarket && !purchased) {
      throw forbidden('This sheet is not shared.');
    }

    const canReadFull = mine || isAdmin || invited || shareValid || purchased;
    const project = serialize(doc as unknown as Record<string, unknown>, canReadFull);
    project.remoteOnly = !mine;
    project.preview = !canReadFull;
    return ok(res, {
      project,
      blueprint: canReadFull ? doc.blueprint ?? null : previewBlueprint(doc.blueprint ?? null),
      access: mine
        ? 'owner'
        : invited
          ? 'collaborator'
          : isAdmin
            ? 'admin'
            : shareValid
              ? 'share'
              : purchased
                ? 'purchased'
                : 'locked',
    });
  }),
);

studioRouter.post(
  '/plans/:projectId/like',
  authenticate,
  asyncHandler(async (req, res) => {
    if (!req.user) throw unauthorized();
    const projectId = req.params.projectId;
    // The like belongs to the signed-in account; the body cannot name someone else.
    const likeId = String(req.user._id);
    const doc = await StudioProject.findOne({ projectId });
    if (!doc) return ok(res, { project: null });
    if (doc.listing?.status !== 'published' && doc.ownerId !== likeId && !isAdminUser(req.user)) {
      throw forbidden('Only market plans can be liked.');
    }
    // Atomic toggle: a read-modify-save of the whole document could clobber
    // a concurrent admin edit (listing/status) made between read and save.
    let updated = await StudioProject.findOneAndUpdate(
      { projectId, likes: likeId },
      { $pull: { likes: likeId } },
      { new: true },
    );
    if (!updated) {
      updated = await StudioProject.findOneAndUpdate(
        { projectId },
        { $addToSet: { likes: likeId } },
        { new: true },
      );
    }
    if (!updated) return ok(res, { project: null });
    if (Array.isArray(updated.likes) && updated.likes.length > 500) {
      updated.likes = updated.likes.slice(0, 500);
      await updated.save();
    }
    emitSyncChanged('projects', { projectId, actorId: likeId });
    return ok(res, { project: serialize(updated.toObject() as unknown as Record<string, unknown>, false) });
  }),
);

studioRouter.delete(
  '/plans/:projectId',
  authenticate,
  asyncHandler(async (req, res) => {
    if (!req.user) throw unauthorized();
    const projectId = req.params.projectId;
    const doc = await StudioProject.findOne({ projectId });
    if (!doc) return ok(res, { removed: false });
    const isAdmin = isAdminUser(req.user);
    if (String(doc.ownerId) !== String(req.user._id) && !isAdmin) throw forbidden('You cannot remove this sheet.');
    await doc.deleteOne();
    await StudioProjectTombstone.updateOne(
      { projectId },
      {
        $setOnInsert: {
          projectId,
          removedBy: String(req.user._id),
          removedByName: req.user.name,
          at: new Date().toISOString(),
        },
      },
      { upsert: true },
    ).catch(() => undefined);
    await StudioActivity.create({
      activityId: `srv_${randomBytes(8).toString('hex')}`,
      actor: req.user.name,
      actorId: String(req.user._id),
      action: `removed “${doc.name}”`,
      at: new Date().toISOString(),
    }).catch(() => undefined);
    emitSyncChanged('projects', { projectId, actorId: String(req.user._id) });
    emitSyncChanged('activity', { projectId, actorId: String(req.user._id) });
    return ok(res, { removed: true });
  }),
);

/** Admins can inspect chart totals without inventing placeholder data. */
studioRouter.get(
  '/admin/overview',
  authenticate,
  adminOnly,
  asyncHandler(async (_req, res) => {
    const projects = await StudioProject.find({}).lean();
    const users = await User.find({ isActive: true }).lean();
    const activity = await StudioActivity.find({}).sort({ at: -1 }).limit(500).lean();
    return ok(res, { projects: projects.length, users: users.length, activity: activity.length });
  }),
);
