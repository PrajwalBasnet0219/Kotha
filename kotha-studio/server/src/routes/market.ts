import { Router, type Request } from 'express';
import { z } from 'zod';
import { KHALTI_MIN_PAISA, PAISA_PER_RUPEE } from '@kotha/shared';
import { PlanPurchase, StudioProject } from '../models';
import { authenticate } from '../middleware/auth';
import { validate, validated } from '../middleware/validate';
import { asyncHandler, ok } from '../utils/http';
import {
  badRequest,
  conflict,
  forbidden,
  notFound,
  paymentRequired,
  serviceUnavailable,
} from '../utils/errors';
import { env } from '../config/env';
import { initiateKhaltiPayment, khaltiConfigured, lookupKhaltiPayment } from '../services/khalti';

export const marketRouter = Router();

/** Prefer the request origin for local/vercel previews, else the configured site. */
function paymentUrls(req: Request): { returnUrl: string; websiteUrl: string } {
  const origin = req.header('origin');
  const usableOrigin = origin && /^https?:\/\//i.test(origin) ? origin.replace(/\/$/, '') : '';
  const websiteUrl =
    usableOrigin && env.KHALTI_WEBSITE_URL.includes('localhost') ? usableOrigin : env.KHALTI_WEBSITE_URL;
  const returnUrl =
    usableOrigin && env.KHALTI_RETURN_URL.includes('localhost')
      ? `${usableOrigin}/checkout/return`
      : env.KHALTI_RETURN_URL;
  return { returnUrl, websiteUrl };
}

function purchaseOrderPrice(plan: { listing?: { price?: number; status?: string } | null }): number {
  const price = Number(plan.listing?.price ?? 0);
  if (!Number.isFinite(price) || price <= 0) return 0;
  return Math.round(price * PAISA_PER_RUPEE);
}

function purchaseView(purchase: Record<string, unknown>) {
  return {
    id: String(purchase._id ?? ''),
    projectId: String(purchase.projectId ?? ''),
    amountPaisa: Number(purchase.amountPaisa ?? 0),
    status: String(purchase.status ?? 'pending'),
    paidAt: purchase.paidAt ?? null,
    transactionId: String(purchase.transactionId ?? ''),
  };
}

/** Signed-in buyer: plans this account has paid for. */
marketRouter.get(
  '/purchases/me',
  authenticate,
  asyncHandler(async (req, res) => {
    if (!req.user) throw badRequest('Authentication required');
    const buyerId = String(req.user._id);
    const purchases = await PlanPurchase.find({ buyerId, status: 'paid' })
      .sort({ paidAt: -1 })
      .lean();
    const ids = purchases.map((entry) => String(entry.projectId));
    const plans = ids.length ? await StudioProject.find({ projectId: { $in: ids } }).lean() : [];
    const byId = new Map(plans.map((plan) => [String(plan.projectId), plan]));
    return ok(
      res,
      purchases.map((entry) => {
        const plan = byId.get(String(entry.projectId));
        return {
          ...purchaseView(entry as unknown as Record<string, unknown>),
          name: plan?.name ?? 'Removed plan',
          owner: plan?.owner ?? '',
          listingStatus: plan?.listing?.status ?? 'unpublished',
        };
      }),
    );
  }),
);

/**
 * Start a Khalti ePayment for a published plan. The amount comes from the
 * plan row in MongoDB — a client cannot choose what it pays.
 */
marketRouter.post(
  '/plans/:projectId/purchase',
  authenticate,
  validate({ params: z.object({ projectId: z.string().min(1).max(120) }) }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw badRequest('Authentication required');
    const { projectId } = validated<{ projectId: string }>(req, 'params');
    const buyerId = String(req.user._id);

    const plan = await StudioProject.findOne({ projectId });
    if (!plan || plan.listing?.status !== 'published') throw notFound('That plan is not on the market.');
    if (String(plan.ownerId) === buyerId) throw forbidden('You already own this plan.');

    const amountPaisa = purchaseOrderPrice(plan);
    if (amountPaisa <= 0) throw badRequest('This plan does not have a valid price yet.');
    if (amountPaisa < KHALTI_MIN_PAISA) throw badRequest('This plan is priced below the payment minimum.');

    const owned = await PlanPurchase.exists({ buyerId, projectId, status: 'paid' });
    if (owned) return ok(res, { alreadyOwned: true });

    if (!khaltiConfigured()) {
      throw serviceUnavailable('Online payments are not configured yet. Ask the studio to enable Khalti.');
    }

    // Self-heal a payment that completed at Khalti but whose verify call
    // never arrived (tab closed, network drop): look up the latest pending
    // pidx before creating or reusing anything. Lookup failures fall through
    // to the normal reuse/create flow below.
    const recoverable = await PlanPurchase.findOne({
      buyerId,
      projectId,
      status: 'pending',
      pidx: { $ne: '' },
      createdAt: { $gt: new Date(Date.now() - 24 * 60 * 60 * 1000) },
    }).sort({ createdAt: -1 });
    const pendingPidx = recoverable?.pidx;
    if (recoverable && pendingPidx && khaltiConfigured()) {
      try {
        const lookup = await lookupKhaltiPayment(pendingPidx);
        if (lookup.pidx === pendingPidx) {
          recoverable.lookedUpAt = new Date();
          if (lookup.status === 'Completed' && lookup.total_amount === recoverable.amountPaisa) {
            recoverable.status = 'paid';
            recoverable.transactionId = lookup.transaction_id ?? '';
            recoverable.paidAt = new Date();
            await recoverable.save();
            return ok(res, { alreadyOwned: true });
          }
          if (
            ['Expired', 'User canceled', 'Refunded', 'Partially Refunded'].includes(lookup.status) ||
            lookup.total_amount !== recoverable.amountPaisa
          ) {
            recoverable.status = 'failed';
            await recoverable.save().catch(() => undefined);
          }
        }
      } catch {
        /* fall through to reuse/create */
      }
    }

    // Reuse a still-open checkout instead of creating a second pidx.
    const pending = await PlanPurchase.findOne({
      buyerId,
      projectId,
      status: 'pending',
      paymentUrl: { $ne: '' },
      createdAt: { $gt: new Date(Date.now() - 20 * 60 * 1000) },
    }).sort({ createdAt: -1 });
    if (pending?.paymentUrl) {
      return ok(res, {
        alreadyOwned: false,
        paymentUrl: pending.paymentUrl,
        amountPaisa: pending.amountPaisa,
        purchase: purchaseView(pending.toObject() as unknown as Record<string, unknown>),
      });
    }

    const purchase = await PlanPurchase.create({
      projectId,
      buyerId,
      sellerId: String(plan.ownerId ?? ''),
      amountPaisa,
      status: 'pending',
      provider: 'khalti',
    });

    try {
      const urls = paymentUrls(req);
      const payment = await initiateKhaltiPayment({
        amountPaisa,
        purchaseOrderId: String(purchase._id),
        purchaseOrderName: plan.name,
        returnUrl: urls.returnUrl,
        websiteUrl: urls.websiteUrl,
        customer: { name: req.user.name, email: req.user.email },
      });

      purchase.pidx = payment.pidx;
      purchase.paymentUrl = payment.payment_url;
      await purchase.save();

      return ok(res, {
        alreadyOwned: false,
        paymentUrl: payment.payment_url,
        amountPaisa,
        purchase: purchaseView(purchase.toObject() as unknown as Record<string, unknown>),
      });
    } catch (error) {
      purchase.status = 'failed';
      await purchase.save().catch(() => undefined);
      throw error;
    }
  }),
);

/**
 * Khalti redirects the browser back with `pidx`. The browser is not trusted:
 * the server looks the payment up with the secret key, checks the exact amount,
 * and only then marks the purchase paid. Idempotent on repeat calls.
 */
marketRouter.post(
  '/purchases/verify',
  authenticate,
  validate({ body: z.object({ pidx: z.string().trim().min(1).max(200) }) }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw badRequest('Authentication required');
    const { pidx } = validated<{ pidx: string }>(req, 'body');
    const buyerId = String(req.user._id);

    const purchase = await PlanPurchase.findOne({ pidx, buyerId });
    if (!purchase) throw notFound('That payment was not found for this account.');
    if (purchase.status === 'paid') return ok(res, purchaseView(purchase.toObject() as unknown as Record<string, unknown>));

    if (!khaltiConfigured()) throw serviceUnavailable('Online payments are not configured yet.');

    const lookup = await lookupKhaltiPayment(pidx);
    purchase.lookedUpAt = new Date();

    if (lookup.pidx !== pidx) {
      await purchase.save();
      throw badRequest('The payment reference did not match.');
    }
    if (lookup.total_amount !== purchase.amountPaisa) {
      purchase.status = 'failed';
      await purchase.save();
      throw conflict('PAYMENT_AMOUNT_MISMATCH', 'The paid amount did not match the plan price.');
    }
    if (lookup.status !== 'Completed') {
      if (['Expired', 'User canceled', 'Refunded', 'Partially Refunded'].includes(lookup.status)) {
        purchase.status = 'failed';
      }
      await purchase.save();
      throw paymentRequired(`Payment is ${lookup.status.toLowerCase()}. Nothing was unlocked.`);
    }

    purchase.status = 'paid';
    purchase.transactionId = lookup.transaction_id ?? '';
    purchase.paidAt = new Date();
    await purchase.save();
    return ok(res, purchaseView(purchase.toObject() as unknown as Record<string, unknown>));
  }),
);
