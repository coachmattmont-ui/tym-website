import assert from 'node:assert/strict';
import test from 'node:test';
import { signStripePayload } from './billing.js';
import { handleWebhook } from '../api/stripe-webhook.js';
import { handleConfirm } from '../api/checkout/confirm.js';
import { KIT_TAG_NAME, addBuyerToKit, formatMoney, formatPhone, postSaleToSlack, saleFromSession, saleMessage } from './notify.js';

const USER = '11111111-1111-4111-8111-111111111111';
const PROJECT = '22222222-2222-4222-8222-222222222222';
const SLACK = 'https://hooks.slack.test/services/T/B/secret';
const ENV = {
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_ANON_KEY: 'anon',
  SUPABASE_SERVICE_ROLE_KEY: 'service',
  STRIPE_SECRET_KEY: 'sk_test_123',
  STRIPE_WEBHOOK_SECRET: 'whsec_test',
  YT_SALES_WEBHOOK_URL: SLACK,
  KIT_API_KEY: 'kit_key'
};

function session(extra = {}) {
  return {
    id: 'cs_test_sale',
    mode: 'payment',
    payment_status: 'paid',
    amount_total: 2900,
    currency: 'usd',
    payment_intent: 'pi_test_sale',
    customer_email: 'ash@example.com',
    customer_details: { name: 'Ashraf Halim', email: 'ash@example.com' },
    client_reference_id: PROJECT,
    metadata: { project_id: PROJECT, user_id: USER },
    ...extra
  };
}

// A tiny fake of Supabase, Stripe, Slack and Kit in one fetch.
function world() {
  const calls = { slack: [], kit: [], entitlements: [] };
  const fetchImpl = async (url, options = {}) => {
    const path = String(url);
    if (path === SLACK) { calls.slack.push(JSON.parse(options.body)); return new Response('ok', { status: 200 }); }
    if (path.startsWith('https://api.kit.com/v4')) {
      calls.kit.push({ path: path.replace('https://api.kit.com/v4', ''), key: options.headers['x-kit-api-key'], body: JSON.parse(options.body) });
      if (path.endsWith('/tags')) return new Response(JSON.stringify({ tag: { id: 77, name: KIT_TAG_NAME } }), { status: 201 });
      return new Response('{}', { status: 200 });
    }
    if (path.includes('/auth/v1/user')) return new Response(JSON.stringify({ id: USER, email: 'ash@example.com' }), { status: 200 });
    if (path.includes('/rest/v1/projects?id=eq.') && (!options.method || options.method === 'GET')) {
      return new Response(JSON.stringify([{ id: PROJECT, owner: USER, edit_until: null }]), { status: 200 });
    }
    if (path.includes('/rest/v1/entitlements?stripe_session_id=')) {
      return new Response(JSON.stringify(calls.entitlements.length ? [{ id: 'e1', edit_until: '2027-01-01T00:00:00Z', project_id: PROJECT }] : []), { status: 200 });
    }
    if (path.endsWith('/rest/v1/entitlements') && options.method === 'POST') {
      calls.entitlements.push(JSON.parse(options.body));
      return new Response(null, { status: 201 });
    }
    if (path.includes('/rest/v1/projects?id=eq.') && options.method === 'PATCH') return new Response(null, { status: 204 });
    if (path.includes('/rest/v1/pending_checkouts')) return new Response(null, { status: 204 });
    if (path.includes('/v1/checkout/sessions/')) return new Response(JSON.stringify(session()), { status: 200 });
    return new Response('{}', { status: 404 });
  };
  return { calls, fetchImpl };
}

async function signedWebhook(env, fetchImpl) {
  const payload = JSON.stringify({ type: 'checkout.session.completed', data: { object: session() } });
  const header = await signStripePayload(payload, env.STRIPE_WEBHOOK_SECRET, Math.floor(Date.now() / 1000));
  return handleWebhook(new Request('https://tymhomes.com/api/stripe-webhook', {
    method: 'POST', headers: { 'stripe-signature': header }, body: payload
  }), env, fetchImpl);
}

test('money reads the way the Slack alert needs', () => {
  assert.equal(formatMoney(2900, 'usd'), '$29.00');
  assert.equal(formatMoney(1500, 'eur'), 'EUR 15.00');
});

test('US phone numbers format for the contact line', () => {
  assert.equal(formatPhone('+15555555555'), '(555) 555-5555');
  assert.equal(formatPhone('5555555555'), '(555) 555-5555');
  assert.equal(formatPhone('+44 20 7946 0958'), '+44 20 7946 0958');
});

test('sale message names the buyer, item, and price', () => {
  const sale = saleFromSession(session(), PROJECT, 1795885483 * 1000);
  assert.equal(saleMessage(sale), '*Ashraf Halim* bought *Layout Tool (30-day editing)* for *$29.00*\nash@example.com');
  assert.equal(saleMessage(sale).includes(PROJECT), false);
  assert.equal(/10:04|MST|project /.test(saleMessage(sale)), false);
});

test('email and phone share a second line when present', () => {
  const both = saleFromSession(session({
    customer_details: { name: 'Ashraf Halim', email: 'ash@example.com', phone: '+15555555555' }
  }), PROJECT);
  assert.equal(saleMessage(both), '*Ashraf Halim* bought *Layout Tool (30-day editing)* for *$29.00*\nash@example.com · (555) 555-5555');

  const phoneOnly = saleFromSession(session({
    customer_email: '',
    customer_details: { name: 'Ashraf Halim', phone: '5555555555' }
  }), PROJECT);
  assert.equal(saleMessage(phoneOnly), '*Ashraf Halim* bought *Layout Tool (30-day editing)* for *$29.00*\n(555) 555-5555');

  const neither = saleFromSession(session({
    customer_email: '',
    customer_details: { name: 'Ashraf Halim' }
  }), PROJECT);
  assert.equal(saleMessage(neither), '*Ashraf Halim* bought *Layout Tool (30-day editing)* for *$29.00*');
});

test('a buyer name cannot ping the channel or build a link', () => {
  const sale = saleFromSession(session({ customer_details: { name: '<!channel> <http://x|y>', email: 'a@b.co' } }), '', 1795885483 * 1000);
  const text = saleMessage(sale);
  assert.equal(text.includes('<!channel>'), false);
  assert.equal(text.includes('<http'), false);
  assert.ok(text.includes('&lt;!channel&gt;'));
});

test('slack and kit helpers do nothing without their settings and never throw', async () => {
  const sale = saleFromSession(session(), PROJECT);
  const boom = async () => { throw new Error('network down'); };
  assert.equal(await postSaleToSlack({}, sale, boom), false);
  assert.equal(await postSaleToSlack({ YT_SALES_WEBHOOK_URL: 'http://insecure.example/x' }, sale, boom), false);
  assert.equal(await postSaleToSlack(ENV, sale, boom), false);
  assert.equal(await addBuyerToKit({}, sale, boom), false);
  assert.equal(await addBuyerToKit(ENV, sale, boom), false);
  assert.equal(await addBuyerToKit(ENV, { ...sale, email: 'not-an-email' }, boom), false);
});

test('kit sync upserts the subscriber, tags them, and enrolls nowhere', async () => {
  const { calls, fetchImpl } = world();
  const ok = await addBuyerToKit(ENV, saleFromSession(session(), PROJECT), fetchImpl);
  assert.equal(ok, true);
  assert.deepEqual(calls.kit.map(c => c.path), ['/subscribers', '/tags', '/tags/77/subscribers']);
  assert.equal(calls.kit[0].body.first_name, 'Ashraf');
  assert.equal(calls.kit[1].body.name, 'layout-tool-purchaser');
  assert.ok(calls.kit.every(c => c.key === 'kit_key'));
  assert.ok(calls.kit.every(c => !/sequence|form/.test(c.path)));
});

test('first grant alerts once; webhook replay and confirm backup stay quiet', async () => {
  const { calls, fetchImpl } = world();
  const first = await signedWebhook(ENV, fetchImpl);
  assert.equal(first.status, 200);
  assert.equal(calls.slack.length, 1);
  assert.equal(calls.slack[0].text, '*Ashraf Halim* bought *Layout Tool (30-day editing)* for *$29.00*\nash@example.com');
  assert.equal(calls.kit.length, 3);

  const replay = await signedWebhook(ENV, fetchImpl);
  assert.equal(replay.status, 200);
  const confirm = await handleConfirm(new Request('https://tymhomes.com/api/checkout/confirm', {
    method: 'POST', headers: { authorization: 'Bearer t' }, body: JSON.stringify({ sessionId: 'cs_test_sale' })
  }), ENV, fetchImpl);
  assert.equal(confirm.status, 200);
  assert.equal(calls.entitlements.length, 1);
  assert.equal(calls.slack.length, 1);
  assert.equal(calls.kit.length, 3);
});

test('confirm alone alerts once when the webhook has not landed', async () => {
  const { calls, fetchImpl } = world();
  const confirm = await handleConfirm(new Request('https://tymhomes.com/api/checkout/confirm', {
    method: 'POST', headers: { authorization: 'Bearer t' }, body: JSON.stringify({ sessionId: 'cs_test_sale' })
  }), ENV, fetchImpl);
  assert.equal(confirm.status, 200);
  assert.equal(calls.slack.length, 1);
});

test('a Slack or Kit outage never fails the grant', async () => {
  const { calls, fetchImpl } = world();
  const flaky = async (url, options) => {
    const path = String(url);
    if (path === SLACK || path.startsWith('https://api.kit.com')) throw new Error('down');
    return fetchImpl(url, options);
  };
  const res = await signedWebhook(ENV, flaky);
  assert.equal(res.status, 200);
  assert.equal(calls.entitlements.length, 1);
  const body = await res.json();
  assert.equal(body.applied, true);
});

test('no alert settings means the webhook behaves as before', async () => {
  const { calls, fetchImpl } = world();
  const { YT_SALES_WEBHOOK_URL, KIT_API_KEY, ...bare } = ENV;
  const res = await signedWebhook(bare, fetchImpl);
  assert.equal(res.status, 200);
  assert.equal(calls.slack.length + calls.kit.length, 0);
});
