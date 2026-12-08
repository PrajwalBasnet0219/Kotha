import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

/** Fixed-window counter shared by every Vercel/Render instance. */
const rateLimitCounterSchema = new Schema(
  {
    key: { type: String, required: true, unique: true, index: true, trim: true, maxlength: 500 },
    count: { type: Number, required: true, default: 0 },
    expiresAt: { type: Date, required: true },
  },
  { versionKey: false },
);
rateLimitCounterSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export type RateLimitCounterDoc = InferSchemaType<typeof rateLimitCounterSchema> & { _id: mongoose.Types.ObjectId };
export const RateLimitCounter: Model<RateLimitCounterDoc> = mongoose.model<RateLimitCounterDoc>(
  'RateLimitCounter',
  rateLimitCounterSchema,
);
