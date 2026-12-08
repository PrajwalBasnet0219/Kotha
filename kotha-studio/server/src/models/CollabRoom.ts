import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

export type CollabCursorState = {
  x: number;
  y: number;
  floorId?: string;
  tool?: string;
};

export type CollabPeerState = {
  id: string;
  name: string;
  color: string;
  joinedAt: number;
  lastSeen: number;
  cursor?: CollabCursorState;
};

const cursorSchema = new Schema(
  {
    x: { type: Number, required: true },
    y: { type: Number, required: true },
    floorId: { type: String },
    tool: { type: String },
  },
  { _id: false },
);

const peerSchema = new Schema(
  {
    id: { type: String, required: true },
    name: { type: String, required: true, trim: true, maxlength: 40 },
    color: { type: String, default: '#6f6f6f' },
    joinedAt: { type: Number, default: Date.now },
    lastSeen: { type: Number, default: Date.now },
    cursor: { type: cursorSchema, required: false },
  },
  { _id: false },
);

/** Shared scene + presence for Vercel serverless and multi-instance hosts. */
const collabRoomSchema = new Schema(
  {
    roomId: { type: String, required: true, unique: true, index: true, trim: true, maxlength: 120 },
    projectId: { type: String, required: true, trim: true, maxlength: 120 },
    ownerId: { type: String, required: true },
    members: { type: [String], default: [] },
    scene: { type: Schema.Types.Mixed, default: null },
    version: { type: Number, default: 0 },
    updatedAt: { type: Number, default: Date.now },
    peers: { type: [peerSchema], default: [] },
  },
  { versionKey: false },
);

export type CollabRoomDoc = InferSchemaType<typeof collabRoomSchema> & { _id: mongoose.Types.ObjectId };
export const CollabRoom: Model<CollabRoomDoc> = mongoose.model<CollabRoomDoc>('CollabRoom', collabRoomSchema);
