import { Router } from 'express';
import {
  deleteMe,
  googleAuth,
  googleAuthBodySchema,
  login,
  loginBodySchema,
  logout,
  me,
  updateMyProfile,
  otpRequest,
  otpVerify,
  passwordResetRequest,
  passwordResetVerify,
  refresh,
  register,
  registerBodySchema,
  signupRequest,
  signupRequestBodySchema,
  signupVerify,
  signupVerifyBodySchema,
} from '../controllers/auth';
import {
  otpRequestSchema,
  otpVerifySchema,
  passwordResetRequestSchema,
  passwordResetVerifySchema,
} from '@kotha/shared';
import { authenticate } from '../middleware/auth';
import { authLimiter, credentialLimiter } from '../middleware/rateLimit';
import { validate } from '../middleware/validate';

/**
 * Public auth surface. Refresh and logout read the httpOnly cookie, so only
 * register/login are rate limited by IP attempts. Google ID-token exchanges and
 * Gmail OTP codes go through the same credential bucket.
 */
export const authRouter = Router();

authRouter.post('/register', authLimiter, validate({ body: registerBodySchema }), register);
authRouter.post('/signup/request', credentialLimiter, validate({ body: signupRequestBodySchema }), signupRequest);
authRouter.post('/signup/verify', credentialLimiter, validate({ body: signupVerifyBodySchema }), signupVerify);
authRouter.post('/password/request', credentialLimiter, validate({ body: passwordResetRequestSchema }), passwordResetRequest);
authRouter.post('/password/verify', credentialLimiter, validate({ body: passwordResetVerifySchema }), passwordResetVerify);
authRouter.post('/login', authLimiter, validate({ body: loginBodySchema }), login);
authRouter.post('/google', authLimiter, validate({ body: googleAuthBodySchema }), googleAuth);
authRouter.post('/otp/request', authLimiter, validate({ body: otpRequestSchema }), otpRequest);
authRouter.post('/otp/verify', authLimiter, validate({ body: otpVerifySchema }), otpVerify);
authRouter.post('/refresh', refresh);
authRouter.post('/logout', logout);
authRouter.get('/me', authenticate, me);
authRouter.put('/me/profile', authenticate, updateMyProfile);
authRouter.delete('/me', authenticate, deleteMe);
