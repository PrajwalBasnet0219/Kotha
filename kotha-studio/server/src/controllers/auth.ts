import {
  loginSchema,
  registerSchema,
  ROLES,
  googleAuthSchema,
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
import { unauthorized } from '../utils/errors';
import { User } from '../models';
import type { Request, Response } from 'express';

export const registerBodySchema = registerSchema.extend({
  role: z.enum(ROLES).default('client'),
  adminCode: z.string().trim().max(120).optional(),
});

export const loginBodySchema = loginSchema;

export const googleAuthBodySchema = googleAuthSchema;

export type RegisterBody = z.infer<typeof registerBodySchema>;
export type LoginBody = z.infer<typeof loginBodySchema>;
export type GoogleAuthBody = z.infer<typeof googleAuthSchema>;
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

const sessionResponse = (session: authService.SessionPayload) => ({
  user: session.user,
  accessToken: session.accessToken,
  expiresIn: session.expiresIn,
});

const presentedRefreshToken = (req: Request): string | undefined => {
  const value = (req.cookies as Record<string, unknown> | undefined)?.[REFRESH_COOKIE];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
};

export const register = asyncHandler(async (req, res) => {
  const body = validated<RegisterBody>(req, 'body');
  const session = await authService.register(body);
  startSession(res, session);
  return created(res, sessionResponse(session));
});

export const login = asyncHandler(async (req, res) => {
  const body = validated<LoginBody>(req, 'body');
  const session = await authService.login(body);
  startSession(res, session);
  return ok(res, sessionResponse(session));
});

export const googleAuth = asyncHandler(async (req, res) => {
  const body = validated<GoogleAuthBody>(req, 'body');
  const session = await authService.googleAuth(body);
  startSession(res, session);
  return ok(res, sessionResponse(session));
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
  return ok(res, sessionResponse(session));
});

/** Sign-up step 1: validate the details and email a 4-digit code. */
export const signupRequest = asyncHandler(async (req, res) => {
  const body = validated<SignupRequestBody>(req, 'body');
  const result = await authService.requestSignup({
    name: body.name,
    email: body.email,
    password: body.password,
    role: body.role === 'designer' ? 'designer' : 'client',
  });
  // Verification disabled: a session is issued immediately, no 4-digit code.
  if (!result.verificationRequired && result.session) {
    startSession(res, result.session);
    return ok(res, {
      ...sessionResponse(result.session),
      expiresInSeconds: 0,
      verificationRequired: false,
    });
  }
  return ok(res, { expiresInSeconds: result.expiresInSeconds, verificationRequired: true });
});

/** Sign-up step 2: the account is only created after this succeeds. */
export const signupVerify = asyncHandler(async (req, res) => {
  const body = validated<SignupVerifyBody>(req, 'body');
  const session = await authService.verifySignup(body);
  startSession(res, session);
  return created(res, sessionResponse(session));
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
  const { sentTo } = await authService.adminPasswordChange(body);
  return ok(res, { sentTo });
});

export const refresh = asyncHandler(async (req, res) => {
  const token = presentedRefreshToken(req);
  if (!token) {
    throw unauthorized('REFRESH_MISSING', 'Session is no longer valid. Sign in again.');
  }
  const session = await authService.refresh(token);
  startSession(res, session);
  return ok(res, sessionResponse(session));
});

export const deleteMe = asyncHandler(async (req, res) => {
  const id = req.user?._id;
  if (!id) throw unauthorized('TOKEN_INVALID', 'Authentication required');
  const email = req.user?.email ?? '';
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
  return ok(res, { user });
});

export const updateMyProfile = asyncHandler(async (req, res) => {
  if (!req.user) throw unauthorized();
  const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 60) : undefined;
  const profile = req.body?.profile && typeof req.body.profile === 'object' ? req.body.profile : undefined;
  const update: Record<string, unknown> = {};
  if (name && name.length >= 2) update.name = name;
  if (profile) {
    // Local-only image data never leaves the device.
    const { avatarData: _avatarData, bannerData: _bannerData, ...rest } = profile as Record<string, unknown>;
    update.profile = rest;
  }
  const user = await User.findByIdAndUpdate(String(req.user._id), update, { new: true });
  if (!user) throw unauthorized();
  return ok(res, { user: { ...authService.toPublicUser(user), profile: (user as unknown as { profile?: unknown }).profile ?? {} } });
});
