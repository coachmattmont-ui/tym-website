import { applyCheckoutSession } from './grant.js';
import { notifySale, saleFromSession } from './notify.js';
import { allowedCheckoutOrigin, layoutReturnUrl } from './origin.js';
import { findOrCreateUserByEmail, sendMagicLink, sessionEmail } from './supabase.js';
import { isUuid } from './billing.js';

function signedInCheckout(session) {
  return isUuid(session && session.metadata && session.metadata.user_id);
}

async function resolveCheckoutUser(session, env, fetchImpl) {
  const email = sessionEmail(session);
  const metaId = session && session.metadata && session.metadata.user_id;
  if (isUuid(metaId)) return { userId: metaId, guest: false, email };
  if (!email) return { error: 'email', status: 500 };
  const found = await findOrCreateUserByEmail(env, email, fetchImpl);
  if (!found.user) return { error: found.error || 'user_create', status: 500 };
  return { userId: found.user.id, guest: true, email, created: !!found.created };
}

async function deliverSigninLink(session, db, env, fetchImpl, { email, projectId, force, idempotent }) {
  if (!email) return { sent: false };
  const pending = typeof db.findCheckoutBySession === 'function'
    ? await db.findCheckoutBySession(session.id)
    : null;
  if (!force && pending && pending.signin_sent_at) return { sent: true, already: true };
  if (!force && !pending && idempotent) return { sent: false, already: true };
  const origin = allowedCheckoutOrigin(
    (pending && pending.return_origin)
    || (session.metadata && session.metadata.return_origin)
    || ''
  ) || 'https://tymhomes.com';
  const redirectTo = layoutReturnUrl(origin, projectId);
  if (!force) {
    const claimed = pending && typeof db.claimSigninSend === 'function'
      ? await db.claimSigninSend(session.id, new Date().toISOString())
      : true;
    if (!claimed) return { sent: true, already: true };
  }
  const sent = await sendMagicLink(env, { email, redirectTo }, fetchImpl);
  if (!sent.ok) {
    if (!force && pending && typeof db.clearSigninSend === 'function') await db.clearSigninSend(session.id);
    return { sent: false, error: sent.error };
  }
  if (pending && typeof db.claimSigninSend === 'function') {
    await db.claimSigninSend(session.id, new Date().toISOString());
  }
  return { sent: true };
}

// Grants the entitlement, then alerts Slack and Kit only when THIS call created
// it. A replayed webhook, the confirm backup, or a reopened checkout all return
// idempotent: true, so they never post twice. Alert failures never change the result.
// Guest checkouts look up or create the buyer from the Stripe email, then send
// one sign-in link. Signed-in checkouts stay on the account that started them.
export async function applyCheckoutSessionAndNotify(session, db, env, fetchImpl = fetch) {
  if (!session || session.mode !== 'payment') return { ok: false, reason: 'mode', status: 200 };
  if (session.payment_status !== 'paid') return { ok: false, reason: 'unpaid', status: 200 };

  const resolved = await resolveCheckoutUser(session, env, fetchImpl);
  if (resolved.error) return { ok: false, reason: resolved.error, status: resolved.status };

  const linked = {
    ...session,
    metadata: { ...(session.metadata || {}), user_id: resolved.userId }
  };
  const result = await applyCheckoutSession(linked, db);
  if (!result || !result.ok) return result;

  if (typeof db.attachCheckoutOwner === 'function') {
    try { await db.attachCheckoutOwner(session.id, resolved.userId); } catch (e) { /* grant already landed */ }
  }

  let signin = { sent: false };
  const signinEmail = resolved.email || sessionEmail(session);
  if (signinEmail) {
    try {
      signin = await deliverSigninLink(linked, db, env, fetchImpl, {
        email: signinEmail,
        projectId: result.projectId,
        force: false,
        idempotent: !!result.idempotent
      });
    } catch (e) {
      signin = { sent: false };
    }
  }

  if (!result.idempotent) {
    try {
      await notifySale(env, saleFromSession(session, result.projectId), fetchImpl);
    } catch (e) {
      // Alerts are best effort.
    }
  }
  return {
    ...result,
    userId: resolved.userId,
    guest: !!resolved.guest,
    email: signinEmail,
    signinSent: !!signin.sent
  };
}

export async function resendCheckoutSignin(session, db, env, fetchImpl = fetch) {
  if (!session || session.payment_status !== 'paid') return { ok: false, reason: 'unpaid', status: 409 };
  const email = sessionEmail(session);
  if (!email) return { ok: false, reason: 'email', status: 409 };
  const pending = typeof db.findCheckoutBySession === 'function'
    ? await db.findCheckoutBySession(session.id)
    : null;
  const entitlement = await db.findEntitlement(session.id);
  if (!entitlement && !(pending && pending.status === 'complete')) {
    return { ok: false, reason: 'pending', status: 409 };
  }
  const projectId = (entitlement && entitlement.project_id)
    || (session.metadata && session.metadata.project_id)
    || session.client_reference_id;
  const signin = await deliverSigninLink(session, db, env, fetchImpl, {
    email,
    projectId,
    force: true
  });
  if (!signin.sent) {
    const status = signin.error === 'rate_limited' ? 429 : 502;
    return { ok: false, reason: signin.error || 'signin_send', status };
  }
  return { ok: true, email };
}

export { signedInCheckout };
