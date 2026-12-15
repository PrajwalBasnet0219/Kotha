import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';
import { MAX_REFRESH_TOKENS, ROLES } from '@kotha/shared';

const tokenSchema = new Schema(
  {
    hash: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false },
);

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 60 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    passwordHash: { type: String, required: false, select: false, default: '' },
    source: { type: String, enum: ['password'], default: 'password', index: true },
    role: { type: String, enum: ROLES, default: 'client', index: true },
    isVerified: { type: Boolean, default: false },
    avatarUrl: { type: String, default: '' },
    phone: { type: String, default: '' },
    address: {
      line: { type: String, default: '' },
      city: { type: String, default: '' },
    },
    refreshTokens: {
      type: [tokenSchema],
      default: [],
      validate: [(v: unknown[]) => v.length <= MAX_REFRESH_TOKENS, 'too many sessions'],
    },
    verifyToken: { type: tokenSchema, default: null },
    resetToken: { type: tokenSchema, default: null },
    otp: { type: String, default: '' },
    otpExpiresAt: { type: Date, default: null },
    // Per-account throttling: wrong-code attempts and the last send time.
    otpAttempts: { type: Number, default: 0 },
    otpSentAt: { type: Date, default: null },
    // Admin-initiated password change waiting for email verification.
    // Kept separate from `otp` so a reset code can never verify this.
    pendingPasswordHash: { type: String, default: '', select: false },
    adminOtp: { type: String, default: '', select: false },
    adminOtpExpiresAt: { type: Date, default: null, select: false },
    adminOtpAttempts: { type: Number, default: 0, select: false },
    adminOtpSentAt: { type: Date, default: null, select: false },
    isActive: { type: Boolean, default: true },
    // Public designer profile fields, synced from the client (incl. capped raster image data URLs).
    profile: { type: Schema.Types.Mixed, default: {} },
    // Private account preferences (theme, notifications, music, layout), synced across devices.
    settings: { type: Schema.Types.Mixed, default: {} },
    roleAudit: {
      type: [{ role: String, note: String, by: { type: Schema.Types.ObjectId, ref: 'User' }, at: Date }],
      default: [],
    },
  },
  { timestamps: true },
);

userSchema.index({ role: 1, createdAt: -1 });

/** Never let a hash escape through toJSON. */
userSchema.set('toJSON', {
  transform: (_doc, ret) => {
    delete (ret as Record<string, unknown>).passwordHash;
    delete (ret as Record<string, unknown>).refreshTokens;
    delete (ret as Record<string, unknown>).verifyToken;
    delete (ret as Record<string, unknown>).resetToken;
    delete (ret as Record<string, unknown>).otp;
    delete (ret as Record<string, unknown>).otpExpiresAt;
    delete (ret as Record<string, unknown>).otpAttempts;
    delete (ret as Record<string, unknown>).otpSentAt;
    delete (ret as Record<string, unknown>).pendingPasswordHash;
    delete (ret as Record<string, unknown>).adminOtp;
    delete (ret as Record<string, unknown>).adminOtpExpiresAt;
    delete (ret as Record<string, unknown>).adminOtpAttempts;
    delete (ret as Record<string, unknown>).adminOtpSentAt;
    return ret;
  },
});

export type UserDoc = InferSchemaType<typeof userSchema> & { _id: mongoose.Types.ObjectId };
export const User: Model<UserDoc> = mongoose.model<UserDoc>('User', userSchema);
