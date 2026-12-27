import {
  clientIp,
  dashboardCookieHeader,
  dashboardPin,
  dashboardPinConfigured,
  pinMatches,
  privateHeaders,
  requestIsUnlocked,
  signDashboardCookie,
  takeDashboardUnlockAttempt
} from '../_lib/dashboard-auth.js';

function unlockJson(status, body, extra) {
  return new Response(JSON.stringify(body), {
    status,
    headers: privateHeaders({
      'content-type': 'application/json; charset=utf-8',
      ...(extra || {})
    })
  });
}

export async function handleDashboardUnlock(request, env, deps = {}) {
  const now = deps.now || Date.now();

  if (request.method === 'GET') {
    const unlocked = await requestIsUnlocked(request, env, now);
    return unlockJson(200, {
      ok: true,
      unlocked,
      configured: dashboardPinConfigured(env)
    });
  }

  if (request.method !== 'POST') {
    return unlockJson(405, { error: 'method' });
  }

  if (!dashboardPinConfigured(env)) {
    return unlockJson(503, {
      error: 'pin_not_configured',
      message: 'Set FUNNEL_DASHBOARD_PIN to a 4-digit PIN to unlock this dashboard.'
    });
  }

  const limiter = deps.limiter || takeDashboardUnlockAttempt;
  const limit = limiter(clientIp(request), now);
  if (!limit.ok) {
    return unlockJson(429, { error: 'rate_limited', message: 'Too many tries. Wait a few minutes and try again.' });
  }

  let body = {};
  try { body = await request.json(); } catch (e) { body = {}; }
  const provided = typeof body.pin === 'string' ? body.pin : '';
  if (!(await pinMatches(provided, env))) {
    return unlockJson(401, { error: 'invalid_pin', message: 'That PIN does not match.' });
  }

  const token = await signDashboardCookie(dashboardPin(env), now);
  return unlockJson(200, { ok: true, unlocked: true }, {
    'set-cookie': dashboardCookieHeader(token, request)
  });
}

export function onRequestGet(context) {
  return handleDashboardUnlock(context.request, context.env || {});
}

export function onRequestPost(context) {
  return handleDashboardUnlock(context.request, context.env || {});
}
