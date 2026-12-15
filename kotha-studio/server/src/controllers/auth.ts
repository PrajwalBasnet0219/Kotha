import {
  loginSchema,
  otpRequestSchema,
  otpVerifySchema,
  signupRequestSchema,
  signupVerifySchema,
  passwordResetRequestSchema,
  passwordResetVerifySchema,
} from '@kotha/shared';
import { z } from 'zod';
import * as authService from '../services/auth';
import {
  REFRESH_COOKIE,
  clearRefreshCookieOptions,
  refreshCookieOptions,
} from '../services/tokens';
import { validate, validated } from '../middleware/validate';
import { asyncHandler, created, ok } from '../utils/http';
import { forbidden, unauthorized } from '../utils/errors';
import { User } from '../models';
import type { Request, Response } from 'express';
import { emitSyncChanged } from '../realtime/syncEvents';

export const loginBodySchema = loginSchema;

export type LoginBody = z.infer<typeof loginBodySchema>;
export type OtpRequestBody = z.infer<typeof otpRequestSchema>;
export type OtpVerifyBody = z.infer<typeof otpVerifySchema>;
export type SignupRequestBody = z.infer<typeof signupRequestSchema>;
export type SignupVerifyBody = z.infer<typeof signupVerifySchema>;
export type PasswordResetRequestBody = z.infer<typeof passwordResetRequestSchema>;
export type PasswordResetVerifyBody = z.infer<typeof passwordResetVerifySchema>;
export type AdminPasswordBody = authService.AdminPasswordInput;

export const signupRequestBodySchema = signupRequestSchema;
export const signupVerifyBodySchema = signupVerifySchema;
export const passwordResetRequestBodySchema = passwordResetRequestSchema;
export const passwordResetVerifyBodySchema = passwordResetVerifySchema;

const startSession = (res: Response, session: authService.SessionPayload): void => {
  res.cookie(REFRESH_COOKIE, session.refreshToken, refreshCookieOptions(session.refreshExpiresAt));
};

/** Public user plus the account's own profile/settings, for sign-in responses. */
const withAccountExtras = async (user: authService.PublicUser) => {
  const doc = (await User.findById(user.id).lean().catch(() => null)) as
    | { profile?: unknown; settings?: unknown }
    | null;
  return {
    ...user,
    profile: doc?.profile ?? {},
    settings: doc?.settings ?? {},
  };
};

const sessionResponse = async (session: authService.SessionPayload) => ({
  user: await withAccountExtras(session.user),
  accessToken: session.accessToken,
  expiresIn: session.expiresIn,
});

const presentedRefreshToken = (req: Request): string | undefined => {
  const value = (req.cookies as Record<string, unknown> | undefined)?.[REFRESH_COOKIE];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
};

export const login = asyncHandler(async (req, res) => {
  const body = validated<LoginBody>(req, 'body');
  const session = await authService.login(body);
  startSession(res, session);
  return ok(res, await sessionResponse(session));
});

export const otpRequest = asyncHandler(async (req, res) => {
  const body = validated<OtpRequestBody>(req, 'body');
  const { expiresInSeconds } = await authService.requestOtp(body);
  return ok(res, { expiresInSeconds });
});

export const otpVerify = asyncHandler(async (req, res) => {
  const body = validated<OtpVerifyBody>(req, 'body');
  const session = await authService.verifyOtp(body);
  startSession(res, session);
  return ok(res, await sessionResponse(session));
});

/** Sign-up step 1: validate the details and email a 6-digit code. */
export const signupRequest = asyncHandler(async (req, res) => {
  const body = validated<SignupRequestBody>(req, 'body');
  const result = await authService.requestSignup({
    name: body.name,
    email: body.email,
    password: body.password,
    role: body.role === 'designer' ? 'designer' : 'client',
  });
  // The session is only issued by `signupVerify`, never here.
  return ok(res, { expiresInSeconds: result.expiresInSeconds, verificationRequired: true });
});

/** Sign-up step 2: the account is only created after this succeeds. */
export const signupVerify = asyncHandler(async (req, res) => {
  const body = validated<SignupVerifyBody>(req, 'body');
  const session = await authService.verifySignup(body);
  startSession(res, session);
  return created(res, await sessionResponse(session));
});

export const passwordResetRequest = asyncHandler(async (req, res) => {
  const body = validated<PasswordResetRequestBody>(req, 'body');
  const { expiresInSeconds } = await authService.requestPasswordReset(body);
  return ok(res, { expiresInSeconds });
});

export const passwordResetVerify = asyncHandler(async (req, res) => {
  const body = validated<PasswordResetVerifyBody>(req, 'body');
  const { email } = await authService.verifyPasswordReset(body);
  return ok(res, { email });
});

export const adminPassword = asyncHandler(async (req, res) => {
  const body = validated<AdminPasswordBody>(req, 'body');
  if (!req.user) throw unauthorized();
  const { sentTo } = await authService.adminPasswordChange(body, req.user.email);
  return ok(res, { sentTo });
});

export const refresh = asyncHandler(async (req, res) => {
  const token = presentedRefreshToken(req);
  if (!token) {
    throw unauthorized('REFRESH_MISSING', 'Session is no longer valid. Sign in again.');
  }
  const session = await authService.refresh(token);
  startSession(res, session);
  return ok(res, await sessionResponse(session));
});

/** Account removal is disabled while soft-lock is on. */
const SOFT_LOCK_ACCOUNTS_ENABLED = true;

export const deleteMe = asyncHandler(async (req, res) => {
  if (!req.user) throw unauthorized('TOKEN_INVALID', 'Authentication required');
  if (!SOFT_LOCK_ACCOUNTS_ENABLED) throw forbidden('Account removal / soft-lock is disabled.');
  const id = req.user._id;
  const email = req.user.email;
  await authService.deleteAccount(String(id));
  await authService.deletePendingSignup(email);
  res.clearCookie(REFRESH_COOKIE, clearRefreshCookieOptions());
  return ok(res, { deleted: true });
});

export const logout = asyncHandler(async (req, res) => {
  await authService.logout(presentedRefreshToken(req));
  res.clearCookie(REFRESH_COOKIE, clearRefreshCookieOptions());
  return ok(res, { ok: true });
});

export const me = asyncHandler(async (req, res) => {
  if (!req.user) throw unauthorized();
  const user = await authService.getMe(String(req.user._id));
  return ok(res, { user: await withAccountExtras(user) });
});

export const changeMyPassword = asyncHandler(async (req, res) => {
  if (!req.user) throw unauthorized();
  const body = validated<{ current: string; next: string }>(req, 'body');
  await authService.changeOwnPassword(String(req.user._id), body.current, body.next);
  return ok(res, { changed: true });
});

const RASTER_DATA_URL = /^data:image\/(png|jpe?g|webp);base64,[a-z0-9+/=\s]+$/i;
const isRasterData = (value: unknown, maxChars: number): value is string =>
  typeof value === 'string' && value.length <= maxChars && RASTER_DATA_URL.test(value);
const isHttpsUrl = (value: unknown): value is string =>
  typeof value === 'string' && /^https:\/\/[^\s]+$/i.test(value);

export const updateMyProfile = asyncHandler(async (req, res) => {  if (!req.user) throw unauthorized();
  const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 60) : undefined;
  const profile = req.body?.profile && typeof req.body.profile === 'object' ? req.body.profile : undefined;
  const update: Record<string, unknown> = {};
  if (name && name.length >= 2) update.name = name;
  if (profile) {
    // Cropped photos sync as capped raster data URLs; anything else is dropped.
    const rest: Record<string, unknown> = { ...(profile as Record<string, unknown>) };
    if ('avatarData' in rest && !isRasterData(rest.avatarData, 350_000)) delete rest.avatarData;
    if ('bannerData' in rest && !isRasterData(rest.bannerData, 900_000)) delete rest.bannerData;
    if ('avatarUrl' in rest && !isHttpsUrl(rest.avatarUrl) && !isRasterData(rest.avatarUrl, 350_000)) delete rest.avatarUrl;
    if ('bannerUrl' in rest && !isHttpsUrl(rest.bannerUrl) && !isRasterData(rest.bannerUrl, 900_000)) delete rest.bannerUrl;
    update.profile = rest;
    // Keep the top-level avatar in step for admin/sign-in surfaces.
    if ('avatarUrl' in rest) update.avatarUrl = isHttpsUrl(rest.avatarUrl) ? rest.avatarUrl : '';
  }
  const user = await User.findByIdAndUpdate(String(req.user._id), update, { new: true });
  if (!user) throw unauthorized();
  emitSyncChanged('profile', { actorId: String(req.user._id) });
  return ok(res, { user: { ...authService.toPublicUser(user), profile: (user as unknown as { profile?: unknown }).profile ?? {} } });
});

/** Account preferences synced across devices. Allow-listed keys only. */
export const updateMySettings = asyncHandler(async (req, res) => {
  if (!req.user) throw unauthorized();
  const body = (req.body ?? {}) as Record<string, unknown>;
  const patch: Record<string, unknown> = {};
  if (body.theme === 'light' || body.theme === 'dark') patch.theme = body.theme;
  if (typeof body.musicMuted === 'boolean') patch.musicMuted = body.musicMuted;
  if (typeof body.musicVolume === 'number' && Number.isFinite(body.musicVolume)) {
    patch.musicVolume = Math.min(1, Math.max(0, body.musicVolume));
  }
  if (typeof body.railCollapsed === 'boolean') patch.railCollapsed = body.railCollapsed;
  if (typeof body.sideCollapsed === 'boolean') patch.sideCollapsed = body.sideCollapsed;
  if (typeof body.adminChartType === 'string' && body.adminChartType.length <= 20) patch.adminChartType = body.adminChartType;
  if (typeof body.soundEnabled === 'boolean') patch.soundEnabled = body.soundEnabled;
  if (typeof body.humanHeight === 'number' && Number.isFinite(body.humanHeight)) {
    patch.humanHeight = Math.min(2400, Math.max(800, body.humanHeight));
  }
  if (body.roof === null) {
    patch.roof = null;
  } else if (body.roof && typeof body.roof === 'object') {
    const roof = body.roof as Record<string, unknown>;
    const roofTypes = ['flat', 'shed', 'gable', 'hip', 'custom'];
    if (typeof roof.type === 'string' && roofTypes.includes(roof.type)) {
      const num = (v: unknown, lo: number, hi: number, fallback: number) =>
        typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;
      patch.roof = {
        type: roof.type,
        pitch: num(roof.pitch, 0, 60, 28),
        overhang: num(roof.overhang, 0, 1500, 450),
        ridge: num(roof.ridge, 0, 1, 0.5),
        lift: num(roof.lift, 0, 5000, 0),
        includeBalcony: roof.includeBalcony === true,
      };
    }
  }
  if (Array.isArray(body.openingTypes)) {
    const clean = (body.openingTypes as unknown[])
      .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object')
      .map((entry) => ({
        id: typeof entry.id === 'string' ? entry.id.slice(0, 60) : '',
        name: typeof entry.name === 'string' ? entry.name.trim().slice(0, 60) : '',
        kind: entry.kind === 'window' ? 'window' : 'door',
        width: typeof entry.width === 'number' && Number.isFinite(entry.width) ? entry.width : 0,
        height: typeof entry.height === 'number' && Number.isFinite(entry.height) ? entry.height : 0,
        sill: typeof entry.sill === 'number' && Number.isFinite(entry.sill) ? entry.sill : 0,
        style: typeof entry.style === 'string' ? entry.style.slice(0, 30) : 'single',
        panels: typeof entry.panels === 'number' && Number.isFinite(entry.panels) ? Math.min(6, Math.max(1, Math.round(entry.panels))) : 1,
      }))
      .filter((entry) => entry.id && entry.name && entry.width >= 100 && entry.width <= 20000 && entry.height >= 100 && entry.height <= 20000)
      .slice(0, 24);
    patch.openingTypes = clean;
  }
  if (typeof body.adminChartMetric === 'string' && body.adminChartMetric.length <= 40) patch.adminChartMetric = body.adminChartMetric;
  if (body.notifications && typeof body.notifications === 'object') {
    const notes: Record<string, boolean> = {};
    for (const key of ['notifications', 'notifActivity', 'notifListings', 'notifHandover']) {
      const value = (body.notifications as Record<string, unknown>)[key];
      if (typeof value === 'boolean') notes[key] = value;
    }
    if (Object.keys(notes).length) patch.notifications = notes;
  }
  const current = (await User.findById(String(req.user._id)).select('settings').lean()) as { settings?: Record<string, unknown> } | null;
  const merged: Record<string, unknown> = {
    ...(current?.settings ?? {}),
    ...patch,
    notifications: { ...((current?.settings?.notifications as Record<string, unknown>) ?? {}), ...((patch.notifications as Record<string, unknown>) ?? {}) },
  };
  const user = await User.findByIdAndUpdate(String(req.user._id), { settings: merged }, { new: true });
  if (!user) throw unauthorized();
  return ok(res, { settings: merged });
});
