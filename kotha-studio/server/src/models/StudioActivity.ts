import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const studioActivitySchema = new Schema(
  {
    activityId: { type: String, required: true, unique: true, trim: true, index: true },
    actor: { type: String, required: true, trim: true },
    actorId: { type: String, default: '', trim: true, index: true },
    action: { type: String, required: true, trim: true },
    at: { type: String, default: () => new Date().toISOString(), index: true },
  },
  { timestamps: false },
);

export type StudioActivityDoc = InferSchemaType<typeof studioActivitySchema> & { _id: mongoose.Types.ObjectId };
export const StudioActivity: Model<StudioActivityDoc> = mongoose.model<StudioActivityDoc>('StudioActivity', studioActivitySchema);
