import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { handleShopCheckout, handleShopItems, buildShopCheckoutPairs, encodeStripeBody } from './shop.js';
import { formatUsd, getProductBySlug, publicShopItem, remainingQuantity, SHOP_PRODUCTS } from './shop-catalog.js';
import { handleWebhook } from '../api/stripe-webhook.js';
import { signStripePayload } from './billing.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const ENV = {
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_ANON_KEY: 'anon',
  SUPABASE_SERVICE_ROLE_KEY: 'service',
  STRIPE_SECRET_KEY: 'sk_test_123',
  STRIPE_WEBHOOK_SECRET: 'whsec_test'
};

test('catalog lookup returns the two seeded club shop items and rejects unknown slugs', () => {
  assert.equal(SHOP_PRODUCTS.length, 2);
  const screen = getProductBySlug('draper-onyx-204-xt1000v');
  const speakers = getProductBySlug('truaudio-ghost-gpw8-7-1');
  assert.equal(screen.title, 'Draper Onyx 204" Fixed-Frame Projector Screen');
  assert.equal(screen.priceCents, 290000);
  assert.equal(screen.msrpCents, 580000);
  assert.equal(screen.quantity, 1);
  assert.equal(screen.image, '/images/club-shop/draper-onyx-204.webp');
  assert.equal(screen.imageAlt, 'Draper Onyx 204-inch fixed-frame projector screen installed in a home theater');
  assert.equal(speakers.priceCents, 150000);
  assert.equal(speakers.msrpCents, 330000);
  assert.equal(speakers.condition, 'Unopened · Project Surplus');
  assert.equal(speakers.image, '/images/club-shop/truaudio-ghost-gpw8-7-1.webp');
  assert.equal(speakers.imageAlt, 'Unopened TruAudio Ghost GPW-8 in-wall speaker boxes');
  assert.equal(getProductBySlug('not-a-real-item'), null);
  assert.equal(formatUsd(290000), '$2,900');
  assert.equal(formatUsd(150000), '$1,500');
  assert.equal(remainingQuantity(screen, 0), 1);
  assert.equal(remainingQuantity(screen, 1), 0);
  assert.equal(publicShopItem(screen, 1).sold, true);

  const html = fs.readFileSync(path.join(ROOT, 'club-shop/index.html'), 'utf8');
  SHOP_PRODUCTS.forEach((product) => {
    assert.match(html, new RegExp(product.image.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.match(html, new RegExp(product.imageAlt.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.equal(fs.existsSync(path.join(ROOT, product.image.replace(/^\//, ''))), true);
  });
  assert.equal(html.includes('/images/theater-hero.webp'), false);
  assert.equal(html.includes('/images/learn/smarthome-brothers-back.webp'), false);
});

test('checkout payload uses the server catalog price and ignores a client price', async () => {
  const product = getProductBySlug('draper-onyx-204-xt1000v');
  const pickup = encodeStripeBody(buildShopCheckoutPairs({
    product,
    fulfillment: 'pickup',
    origin: 'https://tymhomes.com'
  }));
  assert.match(pickup, /unit_amount%5D=290000|line_items%5B0%5D%5Bprice_data%5D%5Bunit_amount%5D=290000/);
  assert.match(pickup, /metadata%5Bkind%5D=club_shop/);
  assert.match(pickup, /metadata%5Bslug%5D=draper-onyx-204-xt1000v/);
  assert.match(pickup, /metadata%5Bfulfillment%5D=pickup/);
  assert.match(pickup, /phone_number_collection%5Benabled%5D=true/);
  assert.equal(pickup.includes('shipping_address_collection'), false);
  assert.equal(pickup.includes('580000'), false);
  assert.equal(pickup.includes('unit_amount%5D=100'), false);

  const ship = encodeStripeBody(buildShopCheckoutPairs({
    product,
    fulfillment: 'ship',
    origin: 'https://tymhomes.com'
  }));
  assert.match(ship, /shipping_address_collection%5Ballowed_countries%5D%5B0%5D=US/);
  assert.match(ship, /metadata%5Bfulfillment%5D=ship/);

  const speakers = getProductBySlug('truaudio-ghost-gpw8-7-1');
  const speakerShip = encodeStripeBody(buildShopCheckoutPairs({
    product: speakers,
    fulfillment: 'ship',
    origin: 'https://tymhomes.com'
  }));
  assert.match(speakerShip, /line_items%5B0%5D%5Bprice_data%5D%5Bunit_amount%5D=150000/);
  assert.match(speakerShip, /shipping_address_collection%5Ballowed_countries%5D%5B0%5D=US/);

  let stripeBody = '';
  const fetchImpl = async (url, options = {}) => {
    const path = String(url);
    if (path.includes('/rest/v1/shop_orders')) {
      return new Response(JSON.stringify([]), { status: 200 });
    }
    if (path.includes('api.stripe.com/v1/checkout/sessions')) {
      stripeBody = String(options.body || '');
      return new Response(JSON.stringify({ id: 'cs_shop', url: 'https://checkout.stripe.com/c/pay/cs_shop' }), { status: 200 });
    }
    return new Response('{}', { status: 404 });
  };

  const res = await handleShopCheckout(new Request('https://tymhomes.com/api/shop-checkout', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      slug: 'draper-onyx-204-xt1000v',
      fulfillment: 'pickup',
      priceCents: 100,
      msrpCents: 1
    })
  }), ENV, fetchImpl);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.url, 'https://checkout.stripe.com/c/pay/cs_shop');
  assert.match(stripeBody, /line_items%5B0%5D%5Bprice_data%5D%5Bunit_amount%5D=290000/);
  assert.equal(stripeBody.includes('unit_amount%5D=100'), false);
});

test('checkout defaults to shipping included and collects a US address', async () => {
  let stripeBody = '';
  const fetchImpl = async (url, options = {}) => {
    const path = String(url);
    if (path.includes('/rest/v1/shop_orders')) {
      return new Response(JSON.stringify([]), { status: 200 });
    }
    if (path.includes('api.stripe.com/v1/checkout/sessions')) {
      stripeBody = String(options.body || '');
      return new Response(JSON.stringify({ id: 'cs_ship', url: 'https://checkout.stripe.com/c/pay/cs_ship' }), { status: 200 });
    }
    return new Response('{}', { status: 404 });
  };
  const res = await handleShopCheckout(new Request('https://tymhomes.com/api/shop-checkout', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ slug: 'truaudio-ghost-gpw8-7-1' })
  }), ENV, fetchImpl);
  assert.equal(res.status, 200);
  assert.match(stripeBody, /line_items%5B0%5D%5Bprice_data%5D%5Bunit_amount%5D=150000/);
  assert.match(stripeBody, /metadata%5Bfulfillment%5D=ship/);
  assert.match(stripeBody, /shipping_address_collection%5Ballowed_countries%5D%5B0%5D=US/);
});

test('sold-out items are rejected before Stripe is called', async () => {
  let stripeCalled = false;
  const fetchImpl = async (url) => {
    const path = String(url);
    if (path.includes('/rest/v1/shop_orders')) {
      return new Response(JSON.stringify([{ slug: 'truaudio-ghost-gpw8-7-1', quantity: 1 }]), { status: 200 });
    }
    if (path.includes('api.stripe.com')) {
      stripeCalled = true;
      return new Response(JSON.stringify({ url: 'https://checkout.stripe.com/x' }), { status: 200 });
    }
    return new Response('{}', { status: 404 });
  };
  const res = await handleShopCheckout(new Request('https://tymhomes.com/api/shop-checkout', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ slug: 'truaudio-ghost-gpw8-7-1', fulfillment: 'ship' })
  }), ENV, fetchImpl);
  assert.equal(res.status, 409);
  const body = await res.json();
  assert.equal(body.error, 'sold_out');
  assert.equal(stripeCalled, false);
});

test('shop-items defaults to catalog quantity when shop_orders is missing', async () => {
  const fetchImpl = async () => new Response(JSON.stringify({ message: 'relation does not exist' }), { status: 404 });
  const res = await handleShopItems(new Request('https://tymhomes.com/api/shop-items'), ENV, fetchImpl);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.items.length, 2);
  body.items.forEach(item => {
    assert.equal(item.sold, false);
    assert.equal(item.remaining, 1);
  });
  assert.equal(body.items[0].image, '/images/club-shop/draper-onyx-204.webp');
  assert.equal(body.items[0].imageAlt, 'Draper Onyx 204-inch fixed-frame projector screen installed in a home theater');
  assert.equal(body.items[1].image, '/images/club-shop/truaudio-ghost-gpw8-7-1.webp');
  assert.equal(body.items[1].imageAlt, 'Unopened TruAudio Ghost GPW-8 in-wall speaker boxes');
});

test('club shop webhook records the sale and does not grant a layout entitlement', async () => {
  const inserts = [];
  const fetchImpl = async (url, options = {}) => {
    const path = String(url);
    if (path.includes('/rest/v1/shop_orders') && (options.method || 'GET') === 'POST') {
      inserts.push(JSON.parse(options.body));
      return new Response('', { status: 201 });
    }
    throw new Error('layout webhook path should not run for club shop: ' + path);
  };
  const session = {
    id: 'cs_shop_paid',
    mode: 'payment',
    payment_status: 'paid',
    amount_total: 290000,
    customer_email: 'buyer@example.com',
    customer_details: { email: 'buyer@example.com', name: 'Buyer', phone: '8015550100' },
    metadata: { kind: 'club_shop', slug: 'draper-onyx-204-xt1000v', fulfillment: 'pickup' }
  };
  const payload = JSON.stringify({ type: 'checkout.session.completed', data: { object: session } });
  const header = await signStripePayload(payload, ENV.STRIPE_WEBHOOK_SECRET, Math.floor(Date.now() / 1000));
  const res = await handleWebhook(new Request('https://tymhomes.com/api/stripe-webhook', {
    method: 'POST',
    headers: { 'stripe-signature': header },
    body: payload
  }), ENV, fetchImpl);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.club_shop, true);
  assert.equal(inserts.length, 1);
  assert.equal(inserts[0].slug, 'draper-onyx-204-xt1000v');
  assert.equal(inserts[0].stripe_session_id, 'cs_shop_paid');
});
