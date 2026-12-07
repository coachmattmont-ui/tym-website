import assert from 'node:assert/strict';
import test from 'node:test';
import { onRequest as onConnect } from '../api/qbo-connect.js';
import { onRequest as onCallback } from '../api/qbo-callback.js';
import { onRequest as onWebhook } from '../api/qbo-webhook.js';
import {
  belowMinimum,
  formatUsd,
  handlePaymentEvent,
  handleQboCallback,
  handleQboConnect,
  handleQboWebhook,
  minAmount,
  paymentEvents,
  paymentMessage,
  verifyQboSignature
} from './qbo.js';

const TOKEN = 'test-token';
const CLIENT_ID = 'client-id';
const CLIENT_SECRET = 'client-secret';
const VERIFIER = 'verifier-token';
const SLACK = 'https://hooks.slack.test/services/T/B/sales-secret-path';
const OLD_REFRESH = 'old-refresh-token';
const NEW_REFRESH = 'new-refresh-token';
const ACCESS = 'access-token-value';

function env(extra = {}) {
  return {
    KIT_WEBHOOK_TOKEN: TOKEN,
    QBO_CLIENT_ID: CLIENT_ID,
    QBO_CLIENT_SECRET: CLIENT_SECRET,
    QBO_WEBHOOK_VERIFIER: VERIFIER,
    SLACK_SALES_WEBHOOK_URL: SLACK,
    ...extra
  };
}

function memoryKv(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    store,
    async get(key, type) {
      if (!store.has(key)) return null;
      const value = store.get(key).value;
      if (type === 'json') return JSON.parse(value);
      return value;
    },
    async put(key, value, opts) { store.set(key, { value, opts }); },
    async delete(key) { store.delete(key); }
  };
}

function connection(overrides = {}) {
  return JSON.stringify({
    refresh_token: OLD_REFRESH,
    access_token: ACCESS,
    access_expires_at: Date.now() + 3600 * 1000,
    realmId: '111',
    ...overrides
  });
}

function paymentBody(extra = {}) {
  return {
    Payment: {
      Id: '77',
      TotalAmt: 1250,
      TxnDate: '2026-12-07',
      CustomerRef: { value: '9', name: 'Ada Lovelace' },
      PaymentMethodRef: { value: '3', name: 'Visa' },
      BillAddr: { Line1: '1 Secret St' },
      PrimaryEmailAddr: { Address: 'ada@example.com' },
      Line: [{ Amount: 1250, LinkedTxn: [{ TxnId: '55', TxnType: 'Invoice' }] }],
      ...extra
    }
  };
}

function invoiceBody() {
  return {
    Invoice: {
      Id: '55',
      DocNumber: '1042',
      BillEmail: { Address: 'ada@example.com' },
      BillAddr: { Line1: '1 Secret St' }
    }
  };
}

async function hmac(body, secret) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body));
  let binary = '';
  for (const byte of new Uint8Array(mac)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function jobs() {
  const pending = [];
  return { pending, waitUntil(p) { pending.push(p); } };
}

test('signature accepts the raw body and rejects a tampered one', async () => {
  const raw = JSON.stringify({ eventNotifications: [] });
  const sig = await hmac(raw, VERIFIER);
  assert.equal(await verifyQboSignature(raw, sig, VERIFIER), true);
  assert.equal(await verifyQboSignature(raw + ' ', sig, VERIFIER), false);
  assert.equal(await verifyQboSignature(raw, sig + 'x', VERIFIER), false);
  assert.equal(await verifyQboSignature(raw, '', VERIFIER), false);
  assert.equal(await verifyQboSignature(raw, sig, ''), false);
  assert.equal(await verifyQboSignature(raw, 'shorter', VERIFIER), false);
});

test('payments under the threshold are skipped and the threshold is configurable', () => {
  assert.equal(minAmount({}), 100);
  assert.equal(minAmount({ QBO_MIN_AMOUNT: '' }), 100);
  assert.equal(minAmount({ QBO_MIN_AMOUNT: 'nope' }), 100);
  assert.equal(minAmount({ QBO_MIN_AMOUNT: '250' }), 250);
  assert.equal(belowMinimum(99.99, 100), true);
  assert.equal(belowMinimum(100, 100), false);
  assert.equal(belowMinimum(250, 250), false);
  assert.equal(belowMinimum(undefined, 100), true);
});

test('the Slack message names the payment and leaves out contact details', () => {
  assert.equal(formatUsd(1250), '$1,250.00');
  assert.equal(formatUsd(100), '$100.00');
  const text = paymentMessage({
    customer: 'Ada Lovelace',
    amount: 1250,
    invoices: ['1042', '1043'],
    date: '2026-12-07',
    method: 'Visa'
  });
  assert.equal(text, [
    ':moneybag: Invoice paid',
    'Customer: Ada Lovelace',
    'Amount: $1,250.00',
    'Invoice: 1042, 1043',
    'Date: 2026-12-07',
    'Method: Visa'
  ].join('\n'));
  const noMethod = paymentMessage({ customer: 'Ada Lovelace', amount: 100, invoices: ['1042'], date: '2026-12-07' });
  assert.equal(noMethod.includes('Method:'), false);
  const emailed = paymentMessage({ customer: 'ada@example.com', amount: 200, invoices: [], date: '2026-12-07' });
  assert.equal(emailed.includes('ada@example.com'), false);
  assert.equal(emailed.includes('Customer:'), false);
  const hostile = paymentMessage({ customer: '<!channel>', amount: 200, invoices: ['<http://x|y>'], date: '2026-12-07', method: '<!here>' });
  assert.equal(hostile.includes('<!channel>'), false);
  assert.equal(hostile.includes('<http'), false);
  assert.equal(hostile.includes('&lt;!channel&gt;'), true);
});

test('connect requires the shared token and starts Intuit OAuth', async () => {
  const kv = memoryKv();
  const denied = await handleQboConnect(new Request('https://tymhomes.com/api/qbo-connect'), env({ QBO_KV: kv }));
  assert.equal(denied.status, 401);
  const res = await onConnect({
    request: new Request('https://tymhomes.com/api/qbo-connect?token=' + TOKEN),
    env: env({ QBO_KV: kv })
  });
  assert.equal(res.status, 302);
  const location = res.headers.get('location');
  const url = new URL(location);
  assert.equal(url.origin + url.pathname, 'https://appcenter.intuit.com/connect/oauth2');
  assert.equal(url.searchParams.get('client_id'), CLIENT_ID);
  assert.equal(url.searchParams.get('response_type'), 'code');
  assert.equal(url.searchParams.get('scope'), 'com.intuit.quickbooks.accounting');
  assert.equal(url.searchParams.get('redirect_uri'), 'https://tymhomes.com/api/qbo-callback');
  assert.equal(location.includes(CLIENT_SECRET), false);
  const state = url.searchParams.get('state');
  assert.match(state, /^[0-9a-f]{64}$/);
  const saved = kv.store.get('qbo:state:' + state);
  assert.equal(saved.value, '1');
  assert.equal(saved.opts.expirationTtl, 600);
});

test('callback stores the refresh token and does not show it', async () => {
  const kv = memoryKv();
  await kv.put('qbo:state:abc', '1', { expirationTtl: 600 });
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url: String(url), body: options.body, authorization: options.headers.authorization });
    return new Response(JSON.stringify({
      access_token: ACCESS,
      refresh_token: NEW_REFRESH,
      expires_in: 3600
    }), { status: 200 });
  };
  const bad = await handleQboCallback(new Request('https://tymhomes.com/api/qbo-callback?code=c&state=nope&realmId=111'), env({ QBO_KV: kv }), fetchImpl, 1_000);
  assert.equal(bad.status, 400);
  assert.equal(calls.length, 0);
  const wired = await onCallback({
    request: new Request('https://tymhomes.com/api/qbo-callback?error=access_denied'),
    env: env({ QBO_KV: kv })
  });
  assert.equal(wired.status, 400);
  assert.match(await wired.text(), /did not connect/);

  const ok = await handleQboCallback(
    new Request('https://tymhomes.com/api/qbo-callback?code=auth-code&state=abc&realmId=111'),
    env({ QBO_KV: kv }),
    fetchImpl,
    1_700_000_000_000
  );
  assert.equal(ok.status, 200);
  const page = await ok.text();
  assert.match(page, /Connected/);
  assert.equal(page.includes(NEW_REFRESH), false);
  assert.equal(page.includes(ACCESS), false);
  assert.equal(page.includes('auth-code'), false);
  assert.equal(kv.store.has('qbo:state:abc'), false);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer');
  assert.equal(calls[0].body, 'grant_type=authorization_code&code=auth-code&redirect_uri=https%3A%2F%2Ftymhomes.com%2Fapi%2Fqbo-callback');
  assert.equal(calls[0].authorization, 'Basic ' + btoa(CLIENT_ID + ':' + CLIENT_SECRET));
  const stored = JSON.parse(kv.store.get('qbo:connection').value);
  assert.equal(stored.refresh_token, NEW_REFRESH);
  assert.equal(stored.access_token, ACCESS);
  assert.equal(stored.realmId, '111');
  assert.equal(stored.access_expires_at, 1_700_000_000_000 + 3600 * 1000);
});

test('an expired access token is refreshed and the new refresh token is saved', async () => {
  const kv = memoryKv({
    'qbo:connection': { value: connection({ access_token: 'stale-access', access_expires_at: 1_000 }) }
  });
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url: String(url), body: options.body, authorization: options.headers && options.headers.authorization });
    if (String(url).includes('/tokens/bearer')) {
      return new Response(JSON.stringify({ access_token: 'fresh-access', refresh_token: NEW_REFRESH, expires_in: 3600 }), { status: 200 });
    }
    if (String(url).includes('/payment/77')) return new Response(JSON.stringify(paymentBody()), { status: 200 });
    if (String(url).includes('/invoice/55')) return new Response(JSON.stringify(invoiceBody()), { status: 200 });
    if (String(url) === SLACK) return new Response('ok', { status: 200 });
    return new Response('no', { status: 404 });
  };
  const result = await handlePaymentEvent(env({ QBO_KV: kv }), {
    realmId: '111', id: '77', operation: 'Create'
  }, fetchImpl, 5_000_000);
  assert.equal(result.posted, true);
  const stored = JSON.parse(kv.store.get('qbo:connection').value);
  assert.equal(stored.refresh_token, NEW_REFRESH);
  assert.equal(stored.access_token, 'fresh-access');
  assert.equal(stored.refresh_token === OLD_REFRESH, false);
  assert.equal(calls[0].url, 'https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer');
  assert.match(calls[0].body, /grant_type=refresh_token/);
  assert.match(calls[0].body, new RegExp('refresh_token=' + OLD_REFRESH));
  assert.equal(result.text.includes('ada@example.com'), false);
  assert.equal(result.text.includes('Secret St'), false);
  assert.match(result.text, /Invoice: 1042/);
  const dedupe = kv.store.get('qbo:posted:111:77');
  assert.equal(dedupe.value, '1');
  assert.equal(dedupe.opts.expirationTtl, 90 * 24 * 60 * 60);
});

test('a live access token is reused and a repeat payment is not posted twice', async () => {
  const kv = memoryKv({ 'qbo:connection': { value: connection() } });
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push(String(url));
    if (String(url).includes('/payment/77')) return new Response(JSON.stringify(paymentBody({ TotalAmt: 100 })), { status: 200 });
    if (String(url).includes('/invoice/55')) return new Response(JSON.stringify(invoiceBody()), { status: 200 });
    if (String(url) === SLACK) return new Response('ok', { status: 200 });
    return new Response('no', { status: 404 });
  };
  const now = Date.now();
  const first = await handlePaymentEvent(env({ QBO_KV: kv }), { realmId: '111', id: '77', operation: 'Create' }, fetchImpl, now);
  const second = await handlePaymentEvent(env({ QBO_KV: kv }), { realmId: '111', id: '77', operation: 'Create' }, fetchImpl, now);
  const update = await handlePaymentEvent(env({ QBO_KV: kv }), { realmId: '111', id: '77', operation: 'Update' }, fetchImpl, now);
  assert.equal(first.posted, true);
  assert.equal(second.reason, 'duplicate');
  assert.equal(update.reason, 'duplicate');
  assert.equal(calls.filter(url => url === SLACK).length, 1);
  assert.equal(calls.some(url => url.includes('/tokens/bearer')), false);
  assert.equal(first.text.includes('Amount: $100.00'), true);
});

test('an Update posts only when that payment has not been posted, and small payments are skipped', async () => {
  const kv = memoryKv({ 'qbo:connection': { value: connection() } });
  const slack = [];
  const fetchImpl = async (url, options = {}) => {
    if (String(url).includes('/payment/8')) return new Response(JSON.stringify(paymentBody({ Id: '8', TotalAmt: 40 })), { status: 200 });
    if (String(url).includes('/payment/9')) return new Response(JSON.stringify(paymentBody({ Id: '9', TotalAmt: 180, PaymentMethodRef: undefined })), { status: 200 });
    if (String(url).includes('/invoice/')) return new Response(JSON.stringify(invoiceBody()), { status: 200 });
    if (String(url) === SLACK) { slack.push(JSON.parse(options.body)); return new Response('ok', { status: 200 }); }
    return new Response('no', { status: 404 });
  };
  const small = await handlePaymentEvent(env({ QBO_KV: kv }), { realmId: '111', id: '8', operation: 'Create' }, fetchImpl, Date.now());
  assert.equal(small.reason, 'below_minimum');
  assert.equal(slack.length, 0);
  assert.equal(kv.store.has('qbo:posted:111:8'), false);

  const update = await handlePaymentEvent(env({ QBO_KV: kv, QBO_MIN_AMOUNT: '150' }), { realmId: '111', id: '9', operation: 'Update' }, fetchImpl, Date.now());
  assert.equal(update.posted, true);
  assert.equal(slack.length, 1);
  assert.equal(update.text.includes('Method:'), false);
  const again = await handlePaymentEvent(env({ QBO_KV: kv }), { realmId: '111', id: '9', operation: 'Update' }, fetchImpl, Date.now());
  assert.equal(again.reason, 'duplicate');
  assert.equal(slack.length, 1);
});

test('the webhook returns 200 before the Slack post and rejects a bad signature', async () => {
  const kv = memoryKv({ 'qbo:connection': { value: connection() } });
  const payload = JSON.stringify({
    eventNotifications: [{
      realmId: '111',
      dataChangeEvent: { entities: [
        { name: 'Payment', id: '77', operation: 'Create' },
        { name: 'Invoice', id: '1', operation: 'Create' },
        { name: 'Payment', id: '3', operation: 'Delete' }
      ] }
    }]
  });
  assert.equal(paymentEvents(JSON.parse(payload)).length, 1);
  const calls = [];
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (String(url).includes('/payment/77')) {
      await gate;
      return new Response(JSON.stringify(paymentBody()), { status: 200 });
    }
    if (String(url).includes('/invoice/55')) return new Response(JSON.stringify(invoiceBody()), { status: 200 });
    if (String(url) === SLACK) return new Response('ok', { status: 200 });
    return new Response('no', { status: 404 });
  };
  const wired = await onWebhook({
    request: new Request('https://tymhomes.com/api/qbo-webhook', {
      method: 'POST',
      headers: { 'intuit-signature': 'nope' },
      body: payload
    }),
    env: env({ QBO_KV: kv }),
    waitUntil() { throw new Error('work should not start'); }
  });
  assert.equal(wired.status, 401);
  assert.equal(calls.length, 0);

  const ctx = jobs();
  const sig = await hmac(payload, VERIFIER);
  const handled = await handleQboWebhook(new Request('https://tymhomes.com/api/qbo-webhook', {
    method: 'POST',
    headers: { 'intuit-signature': sig },
    body: payload
  }), env({ QBO_KV: kv }), ctx, fetchImpl);
  assert.equal(handled.status, 200);
  assert.equal(calls.includes(SLACK), false);
  release();
  await Promise.all(ctx.pending);
  assert.equal(calls.includes(SLACK), true);
  assert.equal(kv.store.get('qbo:posted:111:77').value, '1');
});
