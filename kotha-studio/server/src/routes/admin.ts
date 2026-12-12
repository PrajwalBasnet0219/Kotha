import { Router } from 'express';
import { z } from 'zod';
import { Furniture, Project, SignupRequest, StudioActivity, User } from '../models';
import * as authService from '../services/auth';
import { authenticate } from '../middleware/auth';
import { adminLimiter } from '../middleware/rateLimit';
import { adminOnly } from '../middleware/role';
import { asyncHandler, ok } from '../utils/http';
import { validate } from '../middleware/validate';
import { badRequest, unauthorized } from '../utils/errors';

export const adminRouter = Router();

adminRouter.use(authenticate, adminOnly, adminLimiter);

/**
 * Small read-only surface that proves the admin guard end to end. Real admin
 * features will grow from here.
 */
adminRouter.get(
  '/users',
  asyncHandler(async (_req, res) => {
    const users = await User.find({}).sort({ createdAt: -1 });
    return ok(
      res,
      users.map((user) => ({
        id: String(user._id),
        name: user.name,
        email: user.email,
        role: user.role,
        source: user.source,
        isVerified: user.isVerified,
        isActive: user.isActive,
        avatarUrl: user.avatarUrl ?? '',
        createdAt: (user as unknown as { createdAt?: Date }).createdAt,
        profile: (user as unknown as { profile?: unknown }).profile ?? {},
      })),
    );
  }),
);


/** Admin permanently removes an account; account content is not cascade-deleted. */
adminRouter.delete(
  '/users/:id',
  asyncHandler(async (req, res) => {
    if (!req.user) throw unauthorized();
    const id = req.params.id;
    if (id === String(req.user._id)) throw badRequest('You cannot remove your own account here.');
    const target = await User.findById(id).lean();
    if (!target) return ok(res, { deleted: false });
    await User.deleteOne({ _id: id });
    await SignupRequest.deleteOne({ email: target.email.trim().toLowerCase() });
    return ok(res, { deleted: true });
  }),
);

/**
 * Admin permanently removes activity entries: either the selected ids, or
 * every entry whose day falls inside the inclusive from/to range.
 */
adminRouter.delete(
  '/activity',
  validate({
    body: z.object({
      ids: z.array(z.string().min(1).max(120)).max(500).optional(),
      from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const body = req.validated?.body as { ids?: string[]; from?: string; to?: string };
    if (body.ids && body.ids.length > 0) {
      const result = await StudioActivity.deleteMany({ activityId: { $in: body.ids } });
      return ok(res, { deleted: result.deletedCount ?? 0 });
    }
    if (!body.from || !body.to || body.from > body.to) {
      throw badRequest('Choose a start and end date, with start on or before end.');
    }
    // Entries store ISO timestamps; lexicographic day bounds are chronological.
    const result = await StudioActivity.deleteMany({
      at: { $gte: `${body.from}T00:00:00.000Z`, $lte: `${body.to}T23:59:59.999Z` },
    });
    return ok(res, { deleted: result.deletedCount ?? 0 });
  }),
);

adminRouter.get(
  '/overview',
  asyncHandler(async (_req, res) => {
    const [users, projects, furniture] = await Promise.all([
      User.countDocuments(),
      Project.countDocuments(),
      Furniture.countDocuments(),
    ]);
    return ok(res, { users, projects, furniture });
  }),
);

/** Admin sets a new password; the code goes to the admin's own inbox. */
adminRouter.post(
  '/users/password',
  validate({ body: z.object({ userId: z.string().min(1), newPassword: z.string().min(1) }) }),
  asyncHandler(async (req, res) => {
    const body = req.validated?.body as { userId: string; newPassword: string };
    if (!req.user) throw unauthorized();
    const { sentTo } = await authService.adminPasswordChange(body, req.user.email);
    return ok(res, { sentTo });
  }),
);

/** Step two: apply the pending password once the 6-digit email code matches. */
adminRouter.post(
  '/users/password/verify',
  validate({ body: z.object({ userId: z.string().min(1), code: z.string().regex(/^\d{6}$/) }) }),
  asyncHandler(async (req, res) => {
    const body = req.validated?.body as { userId: string; code: string };
    const { email } = await authService.adminPasswordVerify(body);
    return ok(res, { email });
  }),
);
