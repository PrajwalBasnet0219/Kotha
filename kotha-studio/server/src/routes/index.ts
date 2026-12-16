import { Router } from 'express';
import { authRouter } from './auth';
import { adminRouter } from './admin';
import { studioRouter } from './studio';
import { marketRouter } from './market';
import { collabHttpRouter } from './collabHttp';
import { ok, asyncHandler } from '../utils/http';
import { mailEnabled } from '../config/env';
import { authenticate } from '../middleware/auth';
import { User } from '../models';

export const API_VERSION = '1.0.0';

export const apiRouter = Router();

apiRouter.get('/health', (_req, res) =>
  ok(res, {
    ok: true,
    uptime: Math.round(process.uptime() * 1000) / 1000,
    version: API_VERSION,
    mail: mailEnabled ? 'smtp' : 'none',
  }),
);

apiRouter.get(
  '/designers',
  asyncHandler(async (_req, res) => {
    const designers = await User.find({ role: 'designer', isActive: true }).sort({ createdAt: -1 });
    return ok(
      res,
      designers.map((user) => ({
        id: String(user._id),
        name: user.name,
        role: 'designer',
        avatarUrl: user.avatarUrl ?? '',
        profile: (user as unknown as { profile?: unknown }).profile ?? {},
      })),
    );
  }),
);

/** invite search stuff */
apiRouter.get(
  '/users/search',
  authenticate,
  asyncHandler(async (req, res) => {
    const q = String(req.query.q ?? '').trim();
    if (q.length < 2) return ok(res, []);
    const needle = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const people = await User.find({
      isActive: true,
      _id: { $ne: req.user?._id },
      $or: [{ name: needle }, { email: needle }],
    })
      .select('name email role')
      .sort({ name: 1 })
      .limit(8)
      .lean();
    return ok(
      res,
      people.map((person) => ({
        id: String(person._id),
        name: person.name,
        email: person.email,
        role: person.role,
      })),
    );
  }),
);

apiRouter.use('/auth', authRouter);
apiRouter.use('/admin', adminRouter);
apiRouter.use('/studio', studioRouter);
apiRouter.use('/market', marketRouter);
apiRouter.use('/collab', collabHttpRouter);
