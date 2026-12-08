import { randomInt } from 'node:crypto';
import { MAX_REFRESH_TOKENS, type Role, password } from '@kotha/shared';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { User, type UserDoc } from '../models/User';
import { SignupRequest } from '../models/SignupRequest';
import { isOwner } from '../middleware/role';
import { sendOtpEmail } from './mail';
import { conflict, badRequest, gone, notFound, serviceUnavailable, tooMany, unauthorized } from '../utils/errors';
import { hashPassword, verifyDummyPassword, verifyPassword } from './password';
import {
  sha256,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from './tokens';

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  source: 'password' | 'google';
  isVerified: boolean;
  avatarUrl: string;
  phone: string;
  address: { line: string; city: string };
  createdAt?: Date;
  updatedAt?: Date;
}

export interface SessionPayload {
  user: PublicUser;
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
  refreshExpiresAt: Date;
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface AdminPasswordInput {
  userId: string;
  newPassword: string;
}

export interface SignupRequestInput {
  name: string;
  email: string;
  password: string;
  role: 'client' | 'designer';
}

export interface SignupVerifyInput {
  email: string;
  code: string;
}

export interface PasswordResetVerifyInput {
  email: string;
  code: string;
  password: string;
}

type UserDocument = InstanceType<typeof User>;

/**
 * Explicit allow-list. Never spread a Mongoose document into a response: the
 * schema transform is a safety net, not the contract.
 */
export function toPublicUser(user: UserDoc): PublicUser {
  const timestamps = user as unknown as { createdAt?: Date; updatedAt?: Date };
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    role: user.role as Role,
    source: user.source as 'password' | 'google',
    isVerified: user.isVerified,
    avatarUrl: user.avatarUrl ?? '',
    phone: user.phone ?? '',
    address: {
      line: user.address?.line ?? '',
      city: user.address?.city ?? '',
    },
    createdAt: timestamps.createdAt,
    updatedAt: timestamps.updatedAt,
  };
}

const normalizeEmail = (email: string): string => email.trim().toLowerCase();

/** Drop expired sessions, then keep only the newest MAX_REFRESH_TOKENS. */
function pruneRefreshTokens(user: UserDocument): void {
  const now = Date.now();
  for (let i = user.refreshTokens.length - 1; i >= 0; i -= 1) {
    if (user.refreshTokens[i].expiresAt.getTime() <= now) user.refreshTokens.splice(i, 1);
  }
  if (user.refreshTokens.length > MAX_REFRESH_TOKENS) {
    user.refreshTokens.splice(0, user.refreshTokens.length - MAX_REFRESH_TOKENS);
  }
}

async function issueSession(user: UserDocument): Promise<SessionPayload> {
  if (isOwner(user.email)) user.role = 'admin';
  const role = user.role as Role;
  const refresh = signRefreshToken({ _id: user._id, role });
  user.refreshTokens.push({
    hash: sha256(refresh.token),
    expiresAt: refresh.expiresAt,
    createdAt: new Date(),
  });
  pruneRefreshTokens(user);
  await user.save();

  const access = signAccessToken({ _id: user._id, role });
  return {
    user: toPublicUser(user),
    accessToken: access.token,
    expiresIn: access.expiresIn,
    refreshToken: refresh.token,
    refreshExpiresAt: refresh.expiresAt,
  };
}

export async function login(input: LoginInput): Promise<SessionPayload> {
  const email = normalizeEmail(input.email);
  const user = await User.findOne({ email }).select('+passwordHash');

  if (!user) {
    // Keep the work comparable to a real comparison so timing does not leak.
    await verifyDummyPassword(input.password);
    throw unauthorized('INVALID_CREDENTIALS', 'Invalid email or password');
  }

  if (user.source === 'google') {
    // Google accounts have no password; reset one through email verification.
    throw unauthorized('GOOGLE_ACCOUNT', 'This account has no password. Use email verification or reset.');
  }

  const valid = await verifyPassword(input.password, user.passwordHash ?? '');
  if (!valid) {
    throw unauthorized('INVALID_CREDENTIALS', 'Invalid email or password');
  }

  if (!user.isActive) {
    throw unauthorized('ACCOUNT_INACTIVE', 'This account is not available');
  }

  logger.info({ userId: String(user._id) }, 'user signed in');
  return issueSession(user);
}

export async function changeOwnPassword(
  userId: string,
  current: string,
  next: string,
): Promise<void> {
  const user = await User.findById(userId).select('+passwordHash');
  if (!user || !user.isActive) throw unauthorized('ACCOUNT_INACTIVE', 'This account is not available');
  if (user.source === 'google' || !user.passwordHash) {
    throw badRequest('This account signs in with Google, so it has no studio password.');
  }
  if (!(await verifyPassword(current, user.passwordHash))) {
    throw unauthorized('INVALID_CREDENTIALS', 'That is not your current password.');
  }
  const parsed = password.safeParse(next);
  if (!parsed.success) {
    throw badRequest(parsed.error.issues[0]?.message ?? 'Password is not acceptable.');
  }
  user.passwordHash = await hashPassword(next);
  await user.save();
  logger.info({ userId }, 'password changed');
}

const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_RESEND_MS = 45 * 1000;
const OTP_MAX_ATTEMPTS = 5;

/** Six digits from the OS CSPRNG, never Math.random(). */
const sixDigitCode = (): string => String(randomInt(100_000, 1_000_000));

/** One reply shape for codes, whether or not the address exists. */
const sentLikeReply = () => ({ expiresInSeconds: OTP_TTL_MS / 1000 });


/**
 * Step one of sign-up. Nothing is created in the user collection yet: the
 * request waits in `SignupRequest` until the emailed code comes back.
 *
 * The account is never created here — a valid 6-digit code is always required
 * before `verifySignup` issues a session. This closes the flow where clicking
 * "Send verification code" could log a user in without proving ownership of
 * the email address.
 */
export async function requestSignup(
  input: SignupRequestInput,
): Promise<{ expiresInSeconds: number; verificationRequired: boolean; session?: SessionPayload }> {
  const email = normalizeEmail(input.email);
  const role: 'client' | 'designer' = input.role === 'designer' ? 'designer' : 'client';

  if (await User.exists({ email })) {
    throw conflict('EMAIL_TAKEN', 'An account already exists for that email.');
  }

  const recent = await SignupRequest.findOne({ email }).select('createdAt').lean();
  if (recent?.createdAt && Date.now() - new Date(recent.createdAt).getTime() < 45_000) {
    throw tooMany('A code was just sent. Wait a minute before asking for another one.', 45);
  }

  const code = sixDigitCode();
  await SignupRequest.findOneAndUpdate(
    { email },
    {
      name: input.name.trim(),
      email,
      passwordHash: await hashPassword(input.password),
      role,
      codeHash: sha256(code),
      expiresAt: new Date(Date.now() + OTP_TTL_MS),
      attempts: 0,
      createdAt: new Date(),
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );

  try {
    await sendOtpEmail({ to: email, code, expiresInMinutes: 5, purpose: 'signup' });
  } catch (err) {
    // No code was sent: drop the pending request so it can be retried cleanly.
    await SignupRequest.deleteOne({ email });
    logger.error({ email, err }, 'could not send signup code');
    throw serviceUnavailable(
      'The studio could not send the verification email right now. Please try again in a moment.',
    );
  }
  logger.info({ email, role, expiresInSeconds: OTP_TTL_MS / 1000 }, 'signup code issued');
  return { expiresInSeconds: OTP_TTL_MS / 1000, verificationRequired: true };
}

/**
 * Step two of sign-up. The account is created only after the 6-digit code in
 * the email matches. A verified code also proves ownership, so the user starts
 * with `isVerified: true`.
 */
export async function verifySignup(input: SignupVerifyInput): Promise<SessionPayload> {
  const email = normalizeEmail(input.email);
  const pending = await SignupRequest.findOne({ email });
  if (!pending) {
    throw gone('That sign-up code has expired. Start again to get a new one.');
  }
  if (pending.expiresAt.getTime() <= Date.now()) {
    await pending.deleteOne();
    throw gone('That sign-up code has expired. Start again to get a new one.');
  }

  if (pending.codeHash !== sha256(input.code)) {
    const attempts = (pending.attempts ?? 0) + 1;
    if (attempts >= 5) {
      await pending.deleteOne();
      throw tooMany('Too many wrong codes. Start again to get a new one.', 60);
    }
    pending.attempts = attempts;
    await pending.save();
    throw unauthorized('CODE_INVALID', 'That code did not match. Check the email and try again.');
  }

  // Re-using the same email is allowed: a verified re-sign-up resets the account.
  const user = (await User.findOneAndUpdate(
    { email },
    {
      name: pending.name,
      email,
      passwordHash: pending.passwordHash,
      role: pending.role,
      source: 'password',
      isVerified: true,
      isActive: true,
      roleAudit:
        pending.role === 'designer'
          ? [{ role: 'designer', note: 'designer account re-created after Gmail verification', at: new Date() }]
          : [],
    },
    { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true },
  )) as UserDocument;

  await pending.deleteOne();
  logger.info({ userId: String(user._id), role: user.role }, 'signup verified and account created');
  return issueSession(user);
}

/** Permanently remove a user. No tombstone; the address can be reused. */
export async function deleteAccount(userId: string): Promise<void> {
  await User.deleteOne({ _id: userId });
}

export async function deletePendingSignup(email: string): Promise<void> {
  await SignupRequest.deleteOne({ email: normalizeEmail(email) });
}

/** Sends a reset code to the address on file. The reply never reveals whether it exists. */
export async function requestPasswordReset(input: { email: string }): Promise<{ expiresInSeconds: number }> {
  const email = normalizeEmail(input.email);
  const user = await User.findOne({ email });

  // Always answer the same way so this cannot be used to discover accounts.
  if (!user || user.source === 'google') return sentLikeReply();
  // Per-account resend cooldown, independent of the caller's IP.
  if (user.otpSentAt && Date.now() - user.otpSentAt.getTime() < OTP_RESEND_MS) return sentLikeReply();

  const code = sixDigitCode();
  user.otp = sha256(code);
  user.otpExpiresAt = new Date(Date.now() + OTP_TTL_MS);
  user.otpAttempts = 0;
  user.otpSentAt = new Date();
  await user.save();

  try {
    await sendOtpEmail({ to: email, code, expiresInMinutes: 5, purpose: 'reset' });
  } catch (err) {
    // A failed delivery must not consume the per-account resend cooldown.
    user.otp = '';
    user.otpExpiresAt = null;
    user.otpAttempts = 0;
    user.otpSentAt = null;
    await user.save();
    // Never reveal whether the address exists. The owner can read the log.
    logger.error({ email, err }, 'could not send password reset code');
    return sentLikeReply();
  }
  logger.info({ email, expiresInSeconds: OTP_TTL_MS / 1000 }, 'password reset code issued');
  return sentLikeReply();
}

/** Checks the reset code, writes the new password and revokes old sessions. */
export async function verifyPasswordReset(input: PasswordResetVerifyInput): Promise<{ email: string }> {
  const email = normalizeEmail(input.email);
  const user = await User.findOne({ email }).select('+otp +otpExpiresAt');
  if (!user || user.source === 'google') {
    throw unauthorized('CODE_INVALID', 'That reset code did not match. Request a new one.');
  }

  const matches =
    user.otp === sha256(input.code) &&
    user.otpExpiresAt !== null &&
    (user.otpExpiresAt?.getTime() ?? 0) > Date.now();
  if (!matches) {
    // Per-account attempt cap, not just per-IP. Five misses kill the code.
    user.otpAttempts = (user.otpAttempts ?? 0) + 1;
    if (user.otpAttempts >= OTP_MAX_ATTEMPTS) {
      user.otp = '';
      user.otpExpiresAt = null;
      user.otpAttempts = 0;
      await user.save();
      throw tooMany('Too many wrong reset codes. Request a new one.', 60);
    }
    await user.save();
    throw unauthorized('CODE_INVALID', 'That reset code did not match. Request a new one.');
  }

  user.passwordHash = await hashPassword(input.password);
  user.otp = '';
  user.otpExpiresAt = null;
  user.otpAttempts = 0;
  user.otpSentAt = null;
  // A password reset signs every other device out.
  user.refreshTokens.splice(0, user.refreshTokens.length);
  await user.save();

  logger.info({ email }, 'password reset completed');
  return { email };
}


/** The one-time code a person types in to finish signing in with their Gmail. */
export async function requestOtp(input: { email: string }): Promise<{ expiresInSeconds: number }> {
  const email = normalizeEmail(input.email);
  const user = await User.findOne({ email });
  // Same reply for unknown addresses: no account directory oracle.
  if (!user || !user.isActive) return sentLikeReply();
  if (user.otpSentAt && Date.now() - user.otpSentAt.getTime() < OTP_RESEND_MS) return sentLikeReply();

  const code = sixDigitCode();
  user.otp = sha256(code);
  user.otpExpiresAt = new Date(Date.now() + OTP_TTL_MS);
  user.otpAttempts = 0;
  user.otpSentAt = new Date();
  await user.save();

  try {
    await sendOtpEmail({ to: email, code, expiresInMinutes: 5 });
  } catch (err) {
    logger.error({ email, err }, 'could not send sign-in code');
    user.otp = '';
    user.otpExpiresAt = null;
    user.otpAttempts = 0;
    user.otpSentAt = null;
    await user.save();
    return sentLikeReply();
  }
  logger.info({ email, expiresInSeconds: OTP_TTL_MS / 1000 }, 'otp issued');
  return sentLikeReply();
}

/** Verifies the typed code and finishes the sign-in with that account. */
export async function verifyOtp(input: { email: string; code: string }): Promise<SessionPayload> {
  const email = normalizeEmail(input.email);
  const user = await User.findOne({ email }).select('+otp +otpExpiresAt');
  if (!user) throw unauthorized('OTP_INVALID', 'The code did not match. Request a new one.');

  const codeHash = sha256(input.code);
  const matches = user.otp === codeHash && user.otpExpiresAt !== null && (user.otpExpiresAt?.getTime() ?? 0) > Date.now();
  if (!matches) {
    user.otpAttempts = (user.otpAttempts ?? 0) + 1;
    if (user.otpAttempts >= OTP_MAX_ATTEMPTS) {
      user.otp = '';
      user.otpExpiresAt = null;
      user.otpAttempts = 0;
      await user.save();
      throw tooMany('Too many wrong codes. Request a new one.', 60);
    }
    await user.save();
    throw unauthorized('OTP_INVALID', 'The code did not match. Request a new one.');
  }

  user.otp = '';
  user.otpExpiresAt = null;
  user.otpAttempts = 0;
  user.otpSentAt = null;
  await user.save();

  logger.info({ email }, 'otp verified, session issued');
  return issueSession(user);
}

/**
 * Admin password change, step one.
 *
 * The new password is hashed and held as `pendingPasswordHash`; the current
 * `passwordHash` is NOT touched. The 6-digit code goes to the *admin's* inbox,
 * because the admin is the one who will type it back. Nothing is accepted
 * until `adminPasswordVerify` succeeds.
 */
export async function adminPasswordChange(
  input: AdminPasswordInput,
  actorEmail: string,
): Promise<{ sentTo: string }> {
  const user = await User.findById(input.userId).select('+adminOtpSentAt');
  if (!user) throw notFound('No account found for that address.');
  if (user.source === 'google') {
    throw badRequest('This account signs in with Google, so it has no studio password.');
  }

  const parsed = password.safeParse(input.newPassword);
  if (!parsed.success) {
    throw badRequest(parsed.error.issues[0]?.message ?? 'Password is not acceptable.');
  }

  const adminEmail = normalizeEmail(actorEmail);
  if (!adminEmail) throw badRequest('The administrator email is missing.');

  // Per-account cooldown in addition to IP + admin rate limits.
  const sentAgo = user.adminOtpSentAt ? Date.now() - user.adminOtpSentAt.getTime() : OTP_RESEND_MS;
  if (sentAgo < OTP_RESEND_MS) {
    throw tooMany('A verification code was just sent. Wait before asking for another one.', Math.ceil((OTP_RESEND_MS - sentAgo) / 1000));
  }

  const code = sixDigitCode();
  user.pendingPasswordHash = await hashPassword(input.newPassword);
  user.adminOtp = sha256(code);
  user.adminOtpExpiresAt = new Date(Date.now() + OTP_TTL_MS);
  user.adminOtpAttempts = 0;
  user.adminOtpSentAt = new Date();
  await user.save();

  try {
    await sendOtpEmail({ to: adminEmail, code, expiresInMinutes: 5, purpose: 'admin' });
  } catch (err) {
    // A failed delivery must not leave an unseen pending change + cooldown.
    user.pendingPasswordHash = '';
    user.adminOtp = '';
    user.adminOtpExpiresAt = null;
    user.adminOtpAttempts = 0;
    user.adminOtpSentAt = null;
    await user.save();
    throw err;
  }
  logger.info({ userId: String(user._id), adminEmail }, 'admin password change issued otp');
  return { sentTo: adminEmail };
}

export interface AdminPasswordVerifyInput {
  userId: string;
  code: string;
}

/**
 * Admin password change, step two. The pending password is applied only when
 * the 6-digit email code matches. Old sessions are revoked.
 */
export async function adminPasswordVerify(input: AdminPasswordVerifyInput): Promise<{ email: string }> {
  const user = await User.findById(input.userId).select(
    '+pendingPasswordHash +adminOtp +adminOtpExpiresAt +adminOtpAttempts',
  );
  if (!user) throw notFound('No account found for that address.');

  const matches =
    user.adminOtp === sha256(input.code) &&
    user.adminOtpExpiresAt !== null &&
    (user.adminOtpExpiresAt?.getTime() ?? 0) > Date.now();
  if (!matches) {
    user.adminOtpAttempts = (user.adminOtpAttempts ?? 0) + 1;
    if (user.adminOtpAttempts >= OTP_MAX_ATTEMPTS) {
      user.adminOtp = '';
      user.adminOtpExpiresAt = null;
      user.adminOtpAttempts = 0;
      user.adminOtpSentAt = null;
      user.pendingPasswordHash = '';
      await user.save();
      throw tooMany('Too many wrong codes. Start the change again.', 60);
    }
    await user.save();
    throw unauthorized('CODE_INVALID', 'That code did not match. Request a new change.');
  }
  if (!user.pendingPasswordHash) {
    throw badRequest('No pending password change. Start again.');
  }

  user.passwordHash = user.pendingPasswordHash;
  user.pendingPasswordHash = '';
  user.adminOtp = '';
  user.adminOtpExpiresAt = null;
  user.adminOtpAttempts = 0;
  user.adminOtpSentAt = null;
  // A password change signs every other device out.
  user.refreshTokens.splice(0, user.refreshTokens.length);
  await user.save();

  logger.info({ userId: String(user._id), email: user.email }, 'admin password change verified and applied');
  return { email: user.email };
}

export async function refresh(presentedToken: string): Promise<SessionPayload> {
  const claims = verifyRefreshToken(presentedToken);
  const presentedHash = sha256(presentedToken);

  const user = await User.findById(claims.sub);
  if (!user || !user.isActive) {
    throw unauthorized('REFRESH_INVALID', 'Session is no longer valid. Sign in again.');
  }

  const index = user.refreshTokens.findIndex((entry) => entry.hash === presentedHash);
  if (index === -1) {
    // A refresh token that is not on file is either reused after rotation,
    // revoked, or forged. Treat it as a compromise and drop every session.
    user.refreshTokens.splice(0, user.refreshTokens.length);
    await user.save();
    throw unauthorized('REFRESH_INVALID', 'Session is no longer valid. Sign in again.');
  }

  // Rotation: the presented token dies before the replacement is issued.
  user.refreshTokens.splice(index, 1);
  return issueSession(user);
}

export async function logout(presentedToken?: string): Promise<void> {
  if (!presentedToken) return;

  let subject: string;
  try {
    subject = verifyRefreshToken(presentedToken).sub;
  } catch {
    // An expired or malformed cookie is already useless; clearing it is enough.
    return;
  }

  await User.updateOne(
    { _id: subject },
    { $pull: { refreshTokens: { hash: sha256(presentedToken) } } },
  );
}

export async function getMe(userId: string): Promise<PublicUser> {
  const user = await User.findById(userId);
  if (!user || !user.isActive) {
    throw unauthorized('ACCOUNT_INACTIVE', 'This account is not available');
  }
  return toPublicUser(user);
}
