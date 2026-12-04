import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';
import { ROLES } from '@kotha/shared';

/**
 * A sign-up that asked for a Gmail code but has not verified it yet.
 * The password is already hashed, so the plain password never waits on disk.
 * Mongo's TTL index removes abandoned requests once the code expires.
 */
const signupRequestSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 60 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    passwordHash: { type: String, required: true },
    role: { type: String, enum: ROLES, default: 'client' },
    codeHash: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    attempts: { type: Number, default: 0 },
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false },
);

signupRequestSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export type SignupRequestDoc = InferSchemaType<typeof signupRequestSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const SignupRequest: Model<SignupRequestDoc> = mongoose.model<SignupRequestDoc>(
  'SignupRequest',
  signupRequestSchema,
);
