import type { RequestHandler } from 'express';
import type { Role } from '@kotha/shared';
import { forbidden, unauthorized } from '../utils/errors';

/** Owner addresses are always admins, even if the server role was not promoted. */
const configuredAdminEmails = [process.env.OWNER_EMAILS, process.env.ADMIN_VARIABLE]
  .filter((value): value is string => Boolean(value?.trim()))
  .join(',');
const OWNER_EMAILS = (configuredAdminEmails || 'reikuozaki96@gmail.com')
  .split(',')
  .map((email) => email.trim().toLowerCase())
  .filter(Boolean);

export const isOwner = (email?: string): boolean => Boolean(email && OWNER_EMAILS.includes(email.trim().toLowerCase()));

/** Coarse access: what kind of user is this. Record-level access is authorizeOwnership. */
export const authorizeRole =
  (...roles: Role[]): RequestHandler =>
  (req, _res, next) => {
    if (!req.user) return next(unauthorized());
    if (!roles.includes(req.user.role)) {
      return next(forbidden(`This action needs the ${roles.join(' or ')} role.`));
    }
    next();
  };

export const adminOnly: RequestHandler = (req, _res, next) => {
  if (!req.user) return next(unauthorized());
  if (req.user.role !== 'admin' && !isOwner(req.user.email)) {
    return next(forbidden('This action needs the admin role.'));
  }
  next();
};
export const designerOrAdmin = authorizeRole('designer', 'admin');
