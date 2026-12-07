import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const studioProjectTombstoneSchema = new Schema(
  {
    projectId: { type: String, required: true, unique: true, trim: true, index: true },
    removedBy: { type: String, default: '' },
    removedByName: { type: String, default: '' },
    at: { type: String, default: () => new Date().toISOString() },
  },
  { timestamps: false },
);

export type StudioProjectTombstoneDoc = InferSchemaType<typeof studioProjectTombstoneSchema> & {
  _id: mongoose.Types.ObjectId;
};
export const StudioProjectTombstone: Model<StudioProjectTombstoneDoc> = mongoose.model<StudioProjectTombstoneDoc>(
  'StudioProjectTombstone',
  studioProjectTombstoneSchema,
);
