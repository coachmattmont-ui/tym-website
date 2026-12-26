import { json } from '../_lib/http.js';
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

  const stats = await buildFunnelStats(env, range, { now, fetch: fetchImpl });
  return privateJson(stats.ok || stats.error === 'not_configured' ? 200 : 502, {
    ok: stats.ok,
    ...stats
  });
}

export function onRequestGet(context) {
  return handleFunnelStats(context.request, context.env || {});
}
