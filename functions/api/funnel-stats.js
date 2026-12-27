import { json } from '../_lib/http.js';
import { dashboardPinConfigured, requestIsUnlocked } from '../_lib/dashboard-auth.js';
import { buildFunnelStats, cleanRange } from '../_lib/funnel-stats.js';

function privateJson(status, body) {
  const res = json(status, body);
  const headers = new Headers(res.headers);
  headers.set('cache-control', 'no-store');
  headers.set('x-robots-tag', 'noindex, nofollow');
  return new Response(res.body, { status, headers });
}

export async function handleFunnelStats(request, env, deps = {}) {
  const now = deps.now || Date.now();
  const fetchImpl = deps.fetch || fetch;
  const url = new URL(request.url);
  const range = cleanRange(url.searchParams.get('range') || '30d');

  if (request.method !== 'GET') {
    return privateJson(405, { error: 'method' });
  }

  if (!dashboardPinConfigured(env)) {
    return privateJson(503, {
      error: 'pin_not_configured',
      unlocked: false,
      message: 'Set FUNNEL_DASHBOARD_PIN to a 4-digit PIN to unlock this dashboard.'
    });
  }

  if (!(await requestIsUnlocked(request, env, now))) {
    return privateJson(401, { error: 'locked', unlocked: false });
  }

  const stats = await buildFunnelStats(env, range, { now, fetch: fetchImpl });
  return privateJson(stats.ok || stats.error === 'not_configured' ? 200 : 502, {
    ok: stats.ok,
    unlocked: true,
    ...stats
  });
}

export function onRequestGet(context) {
  return handleFunnelStats(context.request, context.env || {});
}
