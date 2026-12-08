import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { env, isTest } from '../config/env';
import { RateLimitCounter } from '../models/RateLimitCounter';

const limitBody = (message: string) => (req: Request, res: Response) => {
  void req;
  res.status(429).json({ error: { code: 'RATE_LIMITED', message } });
};

const emailOf = (req: Request): string => {
  const body = req.body as { email?: unknown } | undefined;
  return typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
};

const base = {
  // Keep unit tests independent; production + integration behavior uses Mongo.
  skip: (_req: Request) => isTest,
};

type SharedRateLimitOptions = {
  windowMs: number;
  limit: number;
  keyGenerator?: (req: Request) => string;
  handler?: (req: Request, res: Response) => void | Promise<void>;
  skip?: (req: Request) => boolean;
};

async function increment(key: string, expiresAt: Date) {
  try {
    return await RateLimitCounter.findOneAndUpdate(
      { key },
      { $inc: { count: 1 }, $setOnInsert: { expiresAt } },
      { upsert: true, new: true },
    ).lean();
  } catch (err) {
    // Concurrent upserts can race on the unique key; increment the winner.
    if ((err as { code?: number }).code !== 11000) throw err;
    return RateLimitCounter.findOneAndUpdate({ key }, { $inc: { count: 1 } }, { new: true }).lean();
  }
}

/** Atomic shared fixed-window rate limiter for serverless/multi-instance hosts. */
function sharedRateLimit(scope: string, options: SharedRateLimitOptions & typeof base): RequestHandler {
  const windowMs = Math.max(1, options.windowMs);
  const limit = Math.max(1, Math.floor(options.limit));
  const handler = options.handler ?? limitBody('Too many requests. Slow down and try again shortly.');
  const keyGenerator =
    options.keyGenerator ?? ((req: Request) => req.ip || req.socket.remoteAddress || 'unknown');
  const skip = options.skip ?? (() => false);

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (skip(req)) return next();
      const now = Date.now();
      const windowStart = Math.floor(now / windowMs) * windowMs;
      const windowEnd = windowStart + windowMs;
      const generatedKey = keyGenerator(req) || 'unknown';
      const key = `${scope}|${generatedKey}|${windowStart}`.slice(0, 500);
      const result = await increment(key, new Date(windowEnd));
      const count = Number(result?.count ?? 1);
      const remaining = Math.max(0, limit - count);
      const retryAfter = Math.max(1, Math.ceil((windowEnd - now) / 1000));

      res.setHeader('RateLimit-Limit', String(limit));
      res.setHeader('RateLimit-Remaining', String(remaining));
      res.setHeader('RateLimit-Reset', String(Math.ceil((windowEnd - now) / 1000)));
      if (count > limit) {
        res.setHeader('Retry-After', String(retryAfter));
        await handler(req, res);
        return;
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

/** Broad ceiling for the whole API. */
/**
 * Live-collaboration traffic (sync, co-op polling, admin refresh, token
 * refresh) has its own per-account limiters. Counting it against the shared
 * per-IP global bucket let a few open tabs on one network lock everyone out.
 */
const LIVE_PATH = /^\/api(?:\/v1)?\/(?:studio|collab|admin|auth\/refresh)(?:[/?]|$)/;

export const globalLimiter = sharedRateLimit('global', {
  ...base,
  skip: (req) => isTest || LIVE_PATH.test(req.originalUrl),
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  limit: env.RATE_LIMIT_MAX,
  handler: limitBody('Too many requests. Slow down and try again shortly.'),
});

/**
 * Credential requests get a per-address bucket as well as per-address+IP.
 * Shared Mongo counters keep the caps meaningful across serverless instances.
 */
export const authLimiter = sharedRateLimit('auth', {
  ...base,
  windowMs: 15 * 60 * 1000,
  limit: 30,
  handler: limitBody('Too many sign-in attempts. Try again in 15 minutes.'),
});

/** Sign-up + reset codes, counted per email + client address. */
export const credentialLimiter = sharedRateLimit('credential', {
  ...base,
  windowMs: 15 * 60 * 1000,
  limit: 15,
  keyGenerator: (req) => `${req.ip || 'unknown'}|${emailOf(req) || 'unknown'}`,
  handler: limitBody('Too many codes for this address. Wait a few minutes and try again.'),
});

/** Per-email cap independent of source IP; rotating IPs cannot reset it. */
export const emailLimiter = sharedRateLimit('email', {
  ...base,
  windowMs: 15 * 60 * 1000,
  limit: 10,
  keyGenerator: (req) => `email:${emailOf(req) || 'unknown'}`,
  handler: limitBody('Too many requests for this address. Wait a few minutes and try again.'),
});

/** Studio sync runs often; cap writes per signed-in account / address. */
export const syncLimiter = sharedRateLimit('sync', {
  ...base,
  windowMs: 60 * 1000,
  limit: 60,
  keyGenerator: (req) => `sync:${req.user ? String(req.user._id) : req.ip || 'unknown'}`,
  handler: limitBody('The studio is saving too quickly. Give it a moment.'),
});

/** Used by an admin route that may be polled more often than the rest. */
export const adminLimiter = sharedRateLimit('admin', {
  ...base,
  windowMs: 60 * 1000,
  limit: 60,
  keyGenerator: (req) => `admin:${req.user ? String(req.user._id) : req.ip || 'unknown'}`,
  handler: limitBody('Too many admin requests. Try again shortly.'),
});

/** Co-op room polling, scene and cursor pushes: generous, per signed-in account. */
export const collabLimiter = sharedRateLimit('collab', {
  ...base,
  windowMs: 60 * 1000,
  limit: 600,
  keyGenerator: (req) => `collab:${req.user ? String(req.user._id) : req.ip || 'unknown'}`,
  handler: limitBody('Live editing is catching up. Give it a moment.'),
});

/** Plan invites send real email, so keep them tight per account. */
export const inviteLimiter = sharedRateLimit('invite', {
  ...base,
  windowMs: 60 * 60 * 1000,
  limit: 30,
  keyGenerator: (req) => `invite:${req.user ? String(req.user._id) : req.ip || 'unknown'}`,
  handler: limitBody('Too many invitations sent. Try again later.'),
});
