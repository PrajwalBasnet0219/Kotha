import { PlanPurchase } from '../models/PlanPurchase';

/** The single source of truth for "does this account own this plan". */
export async function hasPaidPlan(buyerId: string, projectId: string): Promise<boolean> {
  if (!buyerId || !projectId) return false;
  const found = await PlanPurchase.exists({ buyerId, projectId, status: 'paid' });
  return Boolean(found);
}

/** Batch variant used by the studio sync so one query covers the whole shelf. */
export async function paidPlanIds(buyerId: string, projectIds: string[]): Promise<Set<string>> {
  if (!buyerId || projectIds.length === 0) return new Set();
  const rows = await PlanPurchase.find(
    { buyerId, projectId: { $in: projectIds }, status: 'paid' },
    { projectId: 1 },
  ).lean();
  return new Set(rows.map((row) => String(row.projectId)));
}
