import { createAttemptLimiter } from '../../_lib/access-code.js';
import { json } from '../../_lib/http.js';
import { paymentsConfigured } from '../../_lib/billing.js';
import { resendCheckoutSignin } from '../../_lib/sale.js';
import { retrieveCheckoutSession } from '../../_lib/stripe.js';
import { dbFromEnv, maskEmail } from '../../_lib/supabase.js';

const takeResendAttempt = createAttemptLimiter({ limit: 5, windowMs: 15 * 60 * 1000 });

function clientIp(request) {
  return request.headers.get('cf-connecting-ip')
    || String(request.headers.get('x-forwarded-for') || '').split(',')[0].trim()
    || 'unknown';
}

export async function handleResend(request, env, fetchImpl = fetch, deps = {}) {
  if (!paymentsConfigured(env)) {
    return json(503, { error: 'payments_not_configured', message: 'Payments are not configured yet.' });
  }
  const limiter = deps.limiter || takeResendAttempt;
  const limit = limiter(clientIp(request) + ':' + 'resend', deps.now || Date.now());
  if (!limit.ok) {
    return json(429, { error: 'rate_limited', message: 'Wait a minute, then try sending the link again.' });
  }
  let body = {};
  try { body = await request.json(); } catch (e) { body = {}; }
  const sessionId = typeof body.sessionId === 'string' ? body.sessionId : '';
  if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId)) {
    return json(400, { error: 'session', message: 'Missing the payment session.' });
  }
  const loaded = await retrieveCheckoutSession(env, sessionId, fetchImpl);
  if (loaded.error) return json(502, { error: 'stripe', message: loaded.error });
  const result = await resendCheckoutSignin(loaded.session, dbFromEnv(env, fetchImpl), env, fetchImpl);
  if (!result.ok) {
    const message = result.reason === 'unpaid' || result.reason === 'pending'
      ? 'The payment is not complete yet.'
      : result.reason === 'rate_limited'
        ? 'Wait a minute, then try sending the link again.'
        : 'The sign-in link could not be sent.';
    return json(result.status || 409, { error: result.reason, message });
  }
  return json(200, {
    sent: true,
    emailHint: maskEmail(result.email)
  });
}

export function onRequestPost(context) {
  return handleResend(context.request, context.env || {});
}
