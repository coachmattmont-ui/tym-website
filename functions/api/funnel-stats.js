import { json } from '../_lib/http.js';
import {
  clientIp,
  funnelCookieHeader,
  funnelPinConfigured,
  pinMatches,
  requestIsUnlocked,
  signFunnelCookie,
  takeFunnelUnlockAttempt,
  funnelPin
} from '../_lib/funnel-auth.js';
import { buildFunnelStats, cleanRange } from '../_lib/funnel-stats.js';

function privateJson(status, body, extra) {
  const res = json(status, body);
  const headers = new Headers(res.headers);
  headers.set('cache-control', 'no-store');
  headers.set('x-robots-tag', 'noindex, nofollow');
  if (extra) {
    for (const [key, value] of Object.entries(extra)) headers.set(key, value);
  }
  return new Response(res.body, { status, headers });
}

export async function handleFunnelStats(request, env, deps = {}) {
  const now = deps.now || Date.now();
  const fetchImpl = deps.fetch || fetch;
  const url = new URL(request.url);
  const range = cleanRange(url.searchParams.get('range') || '30d');

  if (!funnelPinConfigured(env)) {
    return privateJson(503, {
      error: 'pin_not_configured',
      message: 'Set FUNNEL_DASHBOARD_PIN, or reuse YT_TEST_ACCESS_CODE, to unlock this dashboard.'
    });
  }

  if (request.method === 'POST') {
    const limiter = deps.limiter || takeFunnelUnlockAttempt;
    const limit = limiter(clientIp(request), now);
    if (!limit.ok) {
      return privateJson(429, { error: 'rate_limited', message: 'Too many tries. Wait a few minutes and try again.' });
    }
    let body = {};
    try { body = await request.json(); } catch (e) { body = {}; }
    const provided = typeof body.pin === 'string' ? body.pin : (typeof body.password === 'string' ? body.password : '');
    if (!(await pinMatches(provided, env))) {
      return privateJson(401, { error: 'invalid_pin', message: 'That PIN does not match.' });
    }
    const token = await signFunnelCookie(funnelPin(env).value, now);
    const unlocked = await requestIsUnlocked(
      new Request(request.url, { headers: { cookie: 'tym_funnel=' + token } }),
      env,
      now
    );
    if (!unlocked) return privateJson(500, { error: 'cookie' });
    if (body.stats) {
      const stats = await buildFunnelStats(env, range, { now, fetch: fetchImpl });
      return privateJson(200, { ok: true, unlocked: true, ...stats }, { 'set-cookie': funnelCookieHeader(token, request) });
    }
    return privateJson(200, { ok: true, unlocked: true }, { 'set-cookie': funnelCookieHeader(token, request) });
  }

  if (request.method !== 'GET') {
    return privateJson(405, { error: 'method' });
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

export function onRequestPost(context) {
  return handleFunnelStats(context.request, context.env || {});
}
