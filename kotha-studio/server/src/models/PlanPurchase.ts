import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

/**
 * A purchase of a published plan. Created only by the server from the plan's
 * stored guide price — the client can never name the amount. `pidx` is the
 * Khalti payment identifier; the purchase is only fulfilled after a server-side
 * lookup confirms `Completed` and the exact amount.
 */
const planPurchaseSchema = new Schema(
  {
    projectId: { type: String, required: true, trim: true, index: true },
    buyerId: { type: String, required: true, trim: true, index: true },
    sellerId: { type: String, default: '', trim: true },
    amountPaisa: { type: Number, required: true, min: 0 },
    status: {
      type: String,
      enum: ['pending', 'paid', 'failed', 'refunded'],
      default: 'pending',
      index: true,
    },
    provider: { type: String, default: 'khalti' },
    pidx: { type: String, unique: true, sparse: true, trim: true },
    transactionId: { type: String, default: '' },
    paymentUrl: { type: String, default: '' },
    paidAt: { type: Date, default: null },
    lookedUpAt: { type: Date, default: null },
  },
  { timestamps: true },
);

planPurchaseSchema.index({ buyerId: 1, projectId: 1, status: 1 });
planPurchaseSchema.index({ projectId: 1, status: 1 });

export type PlanPurchaseDoc = InferSchemaType<typeof planPurchaseSchema> & { _id: mongoose.Types.ObjectId };
export const PlanPurchase: Model<PlanPurchaseDoc> = mongoose.model<PlanPurchaseDoc>(
  'PlanPurchase',
  planPurchaseSchema,
);
