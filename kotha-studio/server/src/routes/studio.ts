import { Router } from 'express';
import { z } from 'zod';
import { StudioActivity, StudioProject, StudioProjectTombstone, User } from '../models';
import { optionalAuth, authenticate } from '../middleware/auth';
import { adminOnly, isOwner } from '../middleware/role';
import { validate } from '../middleware/validate';
import { asyncHandler, ok } from '../utils/http';
import { forbidden, unauthorized } from '../utils/errors';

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
  listing?: { price?: number; status?: string; note?: string } | null;
  reviews?: unknown[];
  share?: unknown;
  publishedAt?: string;
  copiedFrom?: unknown;
  blueprint?: unknown;
};

const listingSchema = z
  .object({
    price: z.coerce.number().min(0).default(0),
    status: z.enum(['pending', 'published', 'rejected']).default('pending'),
    note: z.string().max(500).optional().default(''),
  })
  .nullable()
  .optional();

const projectSchema = z.object({
  id: z.string().min(1).max(120).optional(),
  projectId: z.string().min(1).max(120).optional(),
  name: z.string().trim().min(1).max(120).default('Untitled plan'),
  owner: z.string().trim().min(1).max(80).optional(),
  ownerId: z.string().trim().max(120).optional(),
  status: z.string().max(40).default('draft'),
  lifecycle: z.string().max(40).optional().default('draft'),
  rooms: z.coerce.number().min(0).default(0),
  area: z.coerce.number().min(0).default(0),
  updatedAt: z.string().optional(),
  createdAt: z.string().optional(),
  likes: z.array(z.string().max(120)).max(500).optional().default([]),
  listing: listingSchema,
  reviews: z.array(z.unknown()).max(100).optional().default([]),
  share: z.unknown().optional(),
  publishedAt: z.string().optional().default(''),
  copiedFrom: z.unknown().optional(),
  blueprint: z.unknown().optional(),
});

const syncSchema = z.object({
  projects: z.array(projectSchema).max(500).default([]),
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

function shareIsLive(doc: { share?: unknown }): boolean {
  const share = doc.share as { token?: string; expiresAt?: string; revoked?: boolean } | null;
  if (!share?.token || share.revoked) return false;
  const expires = share.expiresAt ? new Date(share.expiresAt).getTime() : 0;
  return Number.isFinite(expires) && expires > Date.now();
}

function serialize(
  doc: Record<string, unknown>,
  includePrivate = false,
): Record<string, unknown> {
  const id = String(doc.projectId ?? doc.id ?? '');
  const ownerId = String(doc.ownerId ?? '');
  const owner = String(doc.owner ?? '');
  const listing = (doc.listing as { price?: number; status?: string; note?: string } | null | undefined) ?? null;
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
    listing: listing ? { price: Number(listing.price ?? 0), status: listing.status ?? 'pending', note: listing.note ?? '' } : undefined,
    reviews: includePrivate && Array.isArray(doc.reviews) ? doc.reviews : [],
    share: includePrivate ? (doc.share ?? undefined) : undefined,
    blueprint: includePrivate ? (doc.blueprint ?? undefined) : undefined,
    publishedAt: doc.publishedAt ? String(doc.publishedAt) : undefined,
    copiedFrom: doc.copiedFrom ?? undefined,
    remoteOnly: includePrivate ? undefined : true,
  };
}

function cleanListing(input: StudioProjectInput['listing'], current?: { price?: number; status?: string; note?: string } | null) {
  if (input === undefined) return current ?? null;
  if (input === null) return null;
  return {
    price: Math.max(0, Number(input.price ?? current?.price ?? 0)),
    status: input.status === 'published' || input.status === 'rejected' ? input.status : 'pending',
    note: (input.note ?? current?.note ?? '').slice(0, 500),
  };
}

async function publishedProjects(): Promise<Record<string, unknown>[]> {
  const docs = await StudioProject.find({
    $or: [{ 'listing.status': 'published' }, { status: 'ready' }],
  })
    .sort({ updatedAt: -1 })
    .lean();
  const listed = docs.filter((doc) => doc.listing?.status === 'published' || doc.listing);
  return listed
    .filter((doc) => doc.listing?.status === 'published')
    .map((doc) => {
      const serialized = serialize(doc as unknown as Record<string, unknown>, false);
      // `blueprint` ships for published sheets (viewable anyway); `share`
      // tokens + review log stay private.
      return { ...serialized, blueprint: (doc as unknown as { blueprint?: unknown }).blueprint ?? undefined };
    });
}

async function syncPayload(
  reqUser: { _id?: unknown; name?: string; role?: string; email?: string } | undefined,
  scopeAdmin = false,
) {
  const userId = String(reqUser?._id ?? '');
  const isAdmin = scopeAdmin || isAdminUser(reqUser);
  const projectsQuery = isAdmin ? {} : { $or: [{ ownerId: userId }, { 'listing.status': 'published' }] };
  const projectDocs = await StudioProject.find(projectsQuery).sort({ updatedAt: -1 }).lean();
  const projects = projectDocs.map((doc) => {
    const mine = String(doc.ownerId ?? '') === userId;
    // Blueprint ships for owner + admin + published sheets; shared links fetch
    // via GET /studio/plans/:id. Published projects are viewable anyway.
    const canReadBlueprint = isAdmin || mine || doc.listing?.status === 'published';
    return serialize(doc as unknown as Record<string, unknown>, canReadBlueprint);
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
    email: user.email,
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
  validate({ body: z.object({ email: z.string().trim().email().max(180) }) }),
  asyncHandler(async (req, res) => {
    const email = (req.validated?.body as { email: string }).email.trim().toLowerCase();
    const user = await User.findOne({ email, isActive: true }).lean();
    if (!user) return ok(res, { user: null });
    return ok(res, { user: { id: String(user._id), name: user.name, role: user.role } });
  }),
);

/** Public profile: only accounts that are active; private fields are not returned. */
studioRouter.get(
  '/people/:id',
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
    return ok(res, {
      user: {
        id: String(user._id),
        name: user.name,
        email: user.email,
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
    return ok(res, await syncPayload(req.user, isAdminUser(req.user)));
  }),
);

studioRouter.post(
  '/sync',
  authenticate,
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

    for (const incoming of body.projects as StudioProjectInput[]) {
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
      }

      const requestedLifecycle = incoming.lifecycle || (existing?.lifecycle as string | undefined) || 'draft';
      const safeLifecycle =
        !isAdmin && requestedLifecycle === 'published' ? (existing?.lifecycle as string | undefined) || 'draft' : requestedLifecycle;

      const update: Record<string, unknown> = {
        projectId,
        ownerId: actualOwnerId,
        owner: actualOwner,
        name: incoming.name?.trim() || existing?.name || 'Untitled plan',
        status: incoming.status || existing?.status || 'draft',
        lifecycle: safeLifecycle,
        rooms: Math.max(0, Number(incoming.rooms ?? existing?.rooms ?? 0)),
        area: Math.max(0, Number(incoming.area ?? existing?.area ?? 0)),
        updatedAt: incoming.updatedAt || existing?.updatedAt || now,
        createdAt: incoming.createdAt || existing?.createdAt || now,
        likes: Array.isArray(incoming.likes) ? incoming.likes.map(String).slice(0, 500) : existing?.likes ?? [],
        listing: cleanListing(safeListing, existing?.listing as { price?: number; status?: string; note?: string } | null | undefined),
        reviews: incoming.reviews ?? existing?.reviews ?? [],
        share: incoming.share ?? existing?.share ?? null,
        publishedAt: incoming.publishedAt ?? existing?.publishedAt ?? '',
        copiedFrom: incoming.copiedFrom ?? existing?.copiedFrom ?? null,
      };
      // Keep an existing drawing when this sync only changes metadata.
      if (incoming.blueprint !== undefined && incoming.blueprint !== null) {
        // Conflict resolution: never let a stale cached copy overwrite a
        // newer blueprint that another account already saved. Newest wins.
        const incomingDoc = incoming.blueprint as { updatedAt?: string };
        const existingDoc = (existing as { blueprint?: { updatedAt?: string } } | null)?.blueprint ?? null;
        const incomingTime = incomingDoc.updatedAt ? Date.parse(incomingDoc.updatedAt) : NaN;
        const existingTime = existingDoc?.updatedAt ? Date.parse(existingDoc.updatedAt) : -Infinity;
        if (!existingDoc || !Number.isFinite(incomingTime) || incomingTime >= existingTime) {
          update.blueprint = incoming.blueprint;
        }
      }

      await StudioProject.updateOne({ projectId }, { $set: update }, { upsert: true });
    }

    for (const entry of body.activity ?? []) {
      const at = entry.at || now;
      await StudioActivity.updateOne(
        { activityId: entry.id },
        {
          $setOnInsert: {
            activityId: entry.id,
            actor: entry.actor,
            actorId: entry.actorId || userId,
            action: entry.action,
            at,
          },
        },
        { upsert: true },
      );
    }

    return ok(res, await syncPayload(req.user, isAdmin));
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
    if (!mine && !isAdmin && !shareValid && !onMarket) throw forbidden('This sheet is not shared.');

    const project = serialize(doc as unknown as Record<string, unknown>, mine || isAdmin || shareValid || shareIsLive(doc));
    project.remoteOnly = !mine;
    return ok(res, {
      project,
      blueprint: doc.blueprint ?? null,
      access: shareValid ? 'share' : onMarket ? 'market' : mine ? 'owner' : 'admin',
    });
  }),
);

studioRouter.post(
  '/plans/:projectId/like',
  optionalAuth,
  validate({ body: z.object({ userId: z.string().min(1).max(120) }) }),
  asyncHandler(async (req, res) => {
    const projectId = req.params.projectId;
    const { userId } = req.validated?.body as { userId: string };
    const doc = await StudioProject.findOne({ projectId });
    if (!doc) return ok(res, { project: null });
    if (doc.listing?.status !== 'published' && doc.ownerId !== userId && !isAdminUser(req.user)) {
      throw forbidden('Only market plans can be liked.');
    }
    const likes = new Set(Array.isArray(doc.likes) ? doc.likes.map(String) : []);
    if (likes.has(userId)) likes.delete(userId);
    else likes.add(userId);
    doc.likes = [...likes].slice(0, 500);
    await doc.save();
    return ok(res, { project: serialize(doc.toObject() as unknown as Record<string, unknown>, false) });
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
      activityId: `srv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
      actor: req.user.name,
      actorId: String(req.user._id),
      action: `removed “${doc.name}”`,
      at: new Date().toISOString(),
    }).catch(() => undefined);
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
