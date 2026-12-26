import { createAttemptLimiter } from './access-code.js';

export const EVENT_NAMES = [
  'hero_cta_click',
  'secondary_link_click',
  'instant_quote_completed',
  'layout_checkout_started',
  'demo_viewed',
  'guide_started',
  'guide_step',
  'guide_completed',
  'guide_dismissed',
  'guide_restart',
  'pdf_download',
  'ds_card_view',
  'ds_cta_click',
  'page_view',
  'cta_layout_click',
  'cta_design_call_click',
  'cta_skool_click',
  'layout_purchase_completed',
  'call_booked'
];

const NAMES = new Set(EVENT_NAMES);

// Multi-page visits fire a page_view plus CTA clicks. 240 / 15 min keeps
// ordinary browsing from 429ing while still capping a noisy client.
export const takeEventAttempt = createAttemptLimiter({ limit: 240, windowMs: 15 * 60 * 1000 });

function clientIp(request) {
  return request.headers.get('cf-connecting-ip')
    || String(request.headers.get('x-forwarded-for') || '').split(',')[0].trim()
    || 'unknown';
}

export function cleanEvent(body) {
  const src = body && typeof body === 'object' ? body : {};
  const name = NAMES.has(src.name) ? src.name : '';
  const variant = src.variant === 'a' || src.variant === 'b' ? src.variant : '';
  let path = typeof src.path === 'string' ? src.path.slice(0, 180) : '';
  if (!path.startsWith('/') || path.includes('://')) path = '';
  return { name, variant: variant || null, path: path || null };
}

export function cleanHpVariant(value) {
  return value === 'a' || value === 'b' ? value : '';
}

export async function insertEvent(env, event, fetchImpl = fetch) {
  const url = String((env && env.SUPABASE_URL) || '').replace(/\/$/, '');
  const key = env && env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key || !event || !event.name) return { ok: false, stored: false };
  const res = await fetchImpl(url + '/rest/v1/events', {
    method: 'POST',
    headers: {
      apikey: key,
      authorization: 'Bearer ' + key,
      'content-type': 'application/json',
      prefer: 'return=minimal'
    },
    body: JSON.stringify({ name: event.name, variant: event.variant || null, path: event.path || null })
  });
  return { ok: !!res.ok, stored: !!res.ok };
}

export async function recordLayoutPurchase(env, fetchImpl = fetch) {
  try {
    await insertEvent(env, {
      name: 'layout_purchase_completed',
      variant: null,
      path: '/layout/'
    }, fetchImpl);
  } catch (e) {
    // Purchase tracking must never break checkout or the webhook.
  }
}

export async function handleEvent(request, env, deps = {}) {
  const limiter = deps.limiter || takeEventAttempt;
  const fetchImpl = deps.fetch || fetch;
  const limit = limiter(clientIp(request), deps.now || Date.now());
  if (!limit.ok) {
    return new Response(JSON.stringify({ error: 'rate_limited' }), {
      status: 429,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
    });
  }
  let body = {};
  try { body = await request.json(); } catch (e) { body = {}; }
  const event = cleanEvent(body);
  if (!event.name) {
    return new Response(JSON.stringify({ error: 'invalid' }), {
      status: 400,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
    });
  }
  const url = String((env && env.SUPABASE_URL) || '').replace(/\/$/, '');
  const key = env && env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    return new Response(JSON.stringify({ ok: true, stored: false }), {
      status: 202,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
    });
  }
  const stored = await insertEvent(env, event, fetchImpl);
  return new Response(JSON.stringify({ ok: true, stored: stored.stored }), {
    status: stored.ok ? 200 : 202,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
  });
}
