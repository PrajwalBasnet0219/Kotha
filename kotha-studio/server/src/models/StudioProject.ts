import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

export type ListingStatus = 'pending' | 'published' | 'rejected';

const listingSchema = new Schema(
  {
    price: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: ['pending', 'published', 'rejected'], default: 'pending' },
    note: { type: String, default: '' },
  },
  { _id: false },
);

/**
 * Client-side studio projects, mirrored here once an account has a server
 * session. Unlike the Mongoose `Project` legacy model, this keeps Kotha's own
 * blueprint document (floors, walls, rooms, furniture…) verbatim so published
 * sheets can open on any account or device.
 */
const studioProjectSchema = new Schema(
  {
    projectId: { type: String, required: true, unique: true, trim: true, index: true },
    ownerId: { type: String, required: true, trim: true, index: true },
    owner: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true, maxlength: 120, default: 'Untitled plan' },
    status: { type: String, default: 'draft' },
    lifecycle: { type: String, default: 'draft' },
    rooms: { type: Number, default: 0, min: 0 },
    area: { type: Number, default: 0, min: 0 },
    updatedAt: { type: String, default: () => new Date().toISOString() },
    createdAt: { type: String, default: () => new Date().toISOString() },
    likes: { type: [String], default: [] },
    listing: { type: listingSchema, default: null },
    reviews: { type: [Schema.Types.Mixed], default: [] },
    share: { type: Schema.Types.Mixed, default: null },
    /** Account ids the owner invited by email to edit this plan. */
    collaborators: { type: [String], default: [], index: true },
    /** userId -> invitation expiry (29 days); expired invitations must be re-sent. */
    collaboratorExpiresAt: { type: Schema.Types.Mixed, default: {}, required: true },
    publishedAt: { type: String, default: '' },
    copiedFrom: { type: Schema.Types.Mixed, default: null },
    /** Full Kotha BlueprintDoc, stored verbatim; absent means keep existing. */
    blueprint: { type: Schema.Types.Mixed, default: null },
  },
  { timestamps: false },
);

studioProjectSchema.index({ 'listing.status': 1, updatedAt: -1 });
studioProjectSchema.index({ status: 1, updatedAt: -1 });

export type StudioProjectDoc = InferSchemaType<typeof studioProjectSchema> & { _id: mongoose.Types.ObjectId };
export const StudioProject: Model<StudioProjectDoc> = mongoose.model<StudioProjectDoc>('StudioProject', studioProjectSchema);
