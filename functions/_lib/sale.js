import { applyCheckoutSession } from './grant.js';
import { notifySale, saleFromSession } from './notify.js';

// Grants the entitlement, then alerts Slack and Kit only when THIS call created
// it. A replayed webhook, the confirm backup, or a reopened checkout all return
// idempotent: true, so they never post twice. Alert failures never change the result.
export async function applyCheckoutSessionAndNotify(session, db, env, fetchImpl = fetch) {
  const result = await applyCheckoutSession(session, db);
  if (result && result.ok && !result.idempotent) {
    try {
      await notifySale(env, saleFromSession(session, result.projectId), fetchImpl);
    } catch (e) {
      // Alerts are best effort.
    }
  }
  return result;
}
