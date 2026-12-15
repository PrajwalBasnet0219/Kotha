import { Router } from 'express';
import {
  changeMyPassword,
  deleteMe,
  login,
  loginBodySchema,
  logout,
  me,
  updateMyProfile,
  updateMySettings,
  otpRequest,
  otpVerify,
  passwordResetRequest,
  passwordResetVerify,
  refresh,
  signupRequest,
  signupRequestBodySchema,
  signupVerify,
  signupVerifyBodySchema,
} from '../controllers/auth';
import {
  changePasswordSchema,
  otpRequestSchema,
  otpVerifySchema,
  passwordResetRequestSchema,
  passwordResetVerifySchema,
} from '@kotha/shared';
import { authenticate } from '../middleware/auth';
import { authLimiter, credentialLimiter, emailLimiter } from '../middleware/rateLimit';
import { validate } from '../middleware/validate';

/**
 * Public auth surface. Refresh and logout read the httpOnly cookie. Every
 * credential request is capped by both IP + email and by email alone.
 */
export const authRouter = Router();

authRouter.post('/signup/request', credentialLimiter, emailLimiter, validate({ body: signupRequestBodySchema }), signupRequest);
authRouter.post('/signup/verify', credentialLimiter, emailLimiter, validate({ body: signupVerifyBodySchema }), signupVerify);
authRouter.post('/password/request', credentialLimiter, emailLimiter, validate({ body: passwordResetRequestSchema }), passwordResetRequest);
authRouter.post('/password/verify', credentialLimiter, emailLimiter, validate({ body: passwordResetVerifySchema }), passwordResetVerify);
authRouter.post('/login', authLimiter, validate({ body: loginBodySchema }), login);
authRouter.post('/otp/request', authLimiter, emailLimiter, validate({ body: otpRequestSchema }), otpRequest);
authRouter.post('/otp/verify', authLimiter, emailLimiter, validate({ body: otpVerifySchema }), otpVerify);
authRouter.post('/refresh', refresh);
authRouter.post('/logout', logout);
authRouter.get('/me', authenticate, me);
authRouter.post('/me/password', authenticate, validate({ body: changePasswordSchema }), changeMyPassword);
authRouter.put('/me/profile', authenticate, updateMyProfile);
authRouter.put('/me/settings', authenticate, updateMySettings);
authRouter.delete('/me', authenticate, deleteMe);
