import { json } from './http.js';
import { checkoutOriginFromRequest } from './origin.js';
import { getProductBySlug, publicShopItem, remainingQuantity, SHOP_PRODUCTS } from './shop-catalog.js';

export const SHOP_KIND = 'club_shop';
export const FULFILLMENT = new Set(['pickup', 'ship']);

function supabaseBase(env) {
  return String((env && env.SUPABASE_URL) || '').replace(/\/$/, '');
}

function serviceHeaders(env, prefer) {
  const key = env && env.SUPABASE_SERVICE_ROLE_KEY;
  const headers = {
    apikey: key,
    authorization: 'Bearer ' + key,
    'content-type': 'application/json'
  };
  if (prefer) headers.prefer = prefer;
  return headers;
}

function supabaseReady(env) {
  return !!(supabaseBase(env) && env && env.SUPABASE_SERVICE_ROLE_KEY);
}

export function stripeShopConfigured(env) {
  return !!(env && typeof env.STRIPE_SECRET_KEY === 'string' && env.STRIPE_SECRET_KEY.trim());
}

export function cleanFulfillment(value) {
  const next = String(value || '').trim().toLowerCase();
  if (!next) return 'ship';
  return FULFILLMENT.has(next) ? next : '';
}

export function encodeStripeBody(pairs) {
  return pairs.map(([key, value]) => encodeURIComponent(key) + '=' + encodeURIComponent(value)).join('&');
}

export function shopSuccessUrl(origin, slug) {
  return origin + '/club-shop/?ordered=' + encodeURIComponent(slug);
}

export function shopCancelUrl(origin) {
  return origin + '/club-shop/?canceled=1';
}

export function buildShopCheckoutPairs({ product, fulfillment, origin }) {
  const method = cleanFulfillment(fulfillment);
  const pairs = [
    ['mode', 'payment'],
    ['success_url', shopSuccessUrl(origin, product.slug)],
    ['cancel_url', shopCancelUrl(origin)],
    ['client_reference_id', product.slug],
    ['metadata[kind]', SHOP_KIND],
    ['metadata[slug]', product.slug],
    ['metadata[fulfillment]', method],
    ['phone_number_collection[enabled]', 'true'],
    ['line_items[0][quantity]', '1'],
    ['line_items[0][price_data][currency]', 'usd'],
    ['line_items[0][price_data][unit_amount]', String(product.priceCents)],
    ['line_items[0][price_data][product_data][name]', product.title],
    ['line_items[0][price_data][product_data][description]', product.subtitle + ' · ' + product.condition]
  ];
  if (method === 'ship') {
    pairs.push(['shipping_address_collection[allowed_countries][0]', 'US']);
  }
  return pairs;
}

function soldMapFromRows(rows, slugKey) {
  const sold = {};
  if (!Array.isArray(rows)) return sold;
  rows.forEach(row => {
    const slug = row && row[slugKey] ? String(row[slugKey]).trim() : '';
    if (!slug) return;
    const qty = Number(row.quantity);
    sold[slug] = (sold[slug] || 0) + (Number.isFinite(qty) && qty > 0 ? qty : 1);
  });
  return sold;
}

async function readJson(res) {
  const text = await res.text();
  if (!text) return null;
  try { return JSON.parse(text); } catch (e) { return null; }
}

export async function loadSoldBySlug(env, fetchImpl = fetch) {
  if (!supabaseReady(env)) return {};
  const base = supabaseBase(env);
  try {
    const orders = await fetchImpl(
      base + '/rest/v1/shop_orders?select=slug,quantity,stripe_session_id',
      { headers: serviceHeaders(env) }
    );
    if (orders.ok) {
      return soldMapFromRows(await readJson(orders), 'slug');
    }
  } catch (e) { /* missing table or network — fall through */ }

  try {
    const events = await fetchImpl(
      base + '/rest/v1/events?name=eq.club_shop_sold&select=path,variant',
      { headers: serviceHeaders(env) }
    );
    if (events.ok) {
      const rows = await readJson(events);
      const sold = {};
      if (Array.isArray(rows)) {
        rows.forEach(row => {
          const slug = row && row.path ? String(row.path).replace(/^\/club-shop\/\?ordered=/, '').trim() : '';
          const fromPath = slug || (row && row.variant ? String(row.variant).trim() : '');
          if (!fromPath) return;
          sold[fromPath] = (sold[fromPath] || 0) + 1;
        });
      }
      return sold;
    }
  } catch (e) { /* events table missing or name rejected — default to catalog qty */ }

  return {};
}

export async function recordClubShopSale(session, env, fetchImpl = fetch) {
  if (!session || session.payment_status !== 'paid') return { ok: false, stored: false };
  const meta = session.metadata || {};
  if (meta.kind !== SHOP_KIND) return { ok: false, stored: false };
  const product = getProductBySlug(meta.slug);
  if (!product) return { ok: false, stored: false, reason: 'unknown_slug' };
  if (!supabaseReady(env)) return { ok: true, stored: false };

  const details = session.customer_details || {};
  const shipping = session.shipping_details || session.collected_information || {};
  const row = {
    slug: product.slug,
    quantity: 1,
    stripe_session_id: session.id || null,
    fulfillment: cleanFulfillment(meta.fulfillment) || null,
    amount_cents: Number.isInteger(session.amount_total) ? session.amount_total : product.priceCents,
    customer_email: details.email || session.customer_email || null,
    customer_phone: details.phone || null,
    customer_name: details.name || shipping.name || null
  };

  try {
    const inserted = await fetchImpl(supabaseBase(env) + '/rest/v1/shop_orders', {
      method: 'POST',
      headers: serviceHeaders(env, 'return=minimal,resolution=ignore-duplicates'),
      body: JSON.stringify(row)
    });
    if (inserted.ok || inserted.status === 409) return { ok: true, stored: true };
  } catch (e) { /* fall through to events */ }

  try {
    const event = await fetchImpl(supabaseBase(env) + '/rest/v1/events', {
      method: 'POST',
      headers: serviceHeaders(env, 'return=minimal'),
      body: JSON.stringify({
        name: 'club_shop_sold',
        variant: null,
        path: ('/club-shop/?ordered=' + product.slug).slice(0, 180)
      })
    });
    return { ok: true, stored: !!event.ok };
  } catch (e) {
    return { ok: true, stored: false };
  }
}

export async function handleShopItems(request, env, fetchImpl = fetch) {
  if (request.method !== 'GET') return json(405, { error: 'method' });
  const sold = await loadSoldBySlug(env, fetchImpl);
  return json(200, {
    items: SHOP_PRODUCTS.map(product => publicShopItem(product, sold[product.slug] || 0))
  });
}

export async function createShopCheckoutSession({ env, fetchImpl = fetch, product, fulfillment, origin }) {
  const pairs = buildShopCheckoutPairs({ product, fulfillment, origin });
  const res = await fetchImpl('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: {
      authorization: 'Bearer ' + env.STRIPE_SECRET_KEY,
      'content-type': 'application/x-www-form-urlencoded'
    },
    body: encodeStripeBody(pairs)
  });
  const data = await res.json();
  if (!res.ok) {
    const message = data && data.error && data.error.message ? data.error.message : 'Stripe could not start checkout.';
    return { error: message };
  }
  return { id: data.id, url: data.url, body: encodeStripeBody(pairs) };
}

export async function handleShopCheckout(request, env, fetchImpl = fetch) {
  if (!stripeShopConfigured(env)) {
    return json(503, { error: 'payments_not_configured', message: 'Payments are not configured yet.' });
  }
  const origin = checkoutOriginFromRequest(request);
  if (!origin) return json(400, { error: 'origin', message: 'Checkout cannot start from this site address.' });

  let body = {};
  try { body = await request.json(); } catch (e) { body = {}; }

  const product = getProductBySlug(body && body.slug);
  if (!product) return json(404, { error: 'unknown_item', message: 'That item is not in the club shop.' });

  const fulfillment = cleanFulfillment(body && body.fulfillment);
  if (!fulfillment) {
    return json(400, { error: 'fulfillment', message: 'Choose free shipping or local pickup.' });
  }

  const sold = await loadSoldBySlug(env, fetchImpl);
  if (remainingQuantity(product, sold[product.slug] || 0) <= 0) {
    return json(409, { error: 'sold_out', message: 'This item has already sold.' });
  }

  const session = await createShopCheckoutSession({ env, fetchImpl, product, fulfillment, origin });
  if (session.error || !session.url) {
    return json(502, { error: 'stripe', message: session.error || 'Stripe could not start checkout.' });
  }
  return json(200, { url: session.url });
}
