import assert from 'node:assert/strict';
import test from 'node:test';
import { handleCheckout } from '../api/checkout.js';
import { handleConfirm } from '../api/checkout/confirm.js';
import { handleResend } from '../api/checkout/resend.js';
import { handleWebhook } from '../api/stripe-webhook.js';
import { signStripePayload } from './billing.js';
import { allowedCheckoutOrigin, checkoutCancelUrl, checkoutSuccessUrl, layoutReturnUrl } from './origin.js';
import { createCheckoutSession } from './stripe.js';
import { maskEmail } from './supabase.js';
import { createAttemptLimiter } from './access-code.js';

const ENV = {
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_ANON_KEY: 'anon',
  SUPABASE_SERVICE_ROLE_KEY: 'service',
  STRIPE_SECRET_KEY: 'sk_test_123',
  STRIPE_WEBHOOK_SECRET: 'whsec_test'
};

const USER = '11111111-1111-4111-8111-111111111111';
const OTHER = '33333333-3333-4333-8333-333333333333';
const PROJECT = '22222222-2222-4222-8222-222222222222';
const PENDING = '44444444-4444-4444-8444-444444444444';
const GUEST = '55555555-5555-4555-8555-555555555555';

function paidGuestSession(extra = {}) {
  return {
    id: 'cs_test_guest',
    mode: 'payment',
    payment_status: 'paid',
    status: 'complete',
    amount_total: 2900,
    currency: 'usd',
    payment_intent: 'pi_test_guest',
    customer_email: 'buyer@example.com',
    customer_details: { email: 'buyer@example.com', name: 'Buyer' },
    client_reference_id: PROJECT,
    metadata: {
      project_id: PROJECT,
      project_name: 'Kitchen',
      return_origin: extra.origin || 'https://tymhomes.com',
      seed_rooms: 'Kitchen',
      seed_tier: 'better'
    },
    ...extra
  };
}

function world(opts = {}) {
  const state = {
    users: opts.users ? opts.users.map(user => ({ ...user })) : [],
    createdUsers: [],
    pending: opts.pending || null,
    project: opts.project || null,
    entitlements: [],
    otp: [],
    stripeCreates: [],
    signedIn: opts.signedIn || null
  };
  const fetchImpl = async (url, options = {}) => {
    const path = String(url);
    const method = options.method || 'GET';
    if (path.endsWith('/auth/v1/user')) {
      if (!state.signedIn) return new Response('{}', { status: 401 });
      return new Response(JSON.stringify(state.signedIn), { status: 200 });
    }
    if (path.includes('/auth/v1/admin/users') && method === 'GET') {
      const filter = decodeURIComponent((path.split('filter=')[1] || '').split('&')[0] || '');
      const users = state.users.filter(user => !filter || String(user.email).includes(filter));
      return new Response(JSON.stringify({ users }), { status: 200 });
    }
    if (path.endsWith('/auth/v1/admin/users') && method === 'POST') {
      const body = JSON.parse(options.body);
      const existing = state.users.find(user => user.email === body.email);
      if (existing) return new Response(JSON.stringify({ error: 'already registered' }), { status: 422 });
      const user = { id: opts.newUserId || OTHER, email: body.email };
      state.users.push(user);
      state.createdUsers.push(user);
      return new Response(JSON.stringify(user), { status: 200 });
    }
    if (path.includes('/auth/v1/otp')) {
      state.otp.push({ url: path, body: JSON.parse(options.body) });
      return new Response('{}', { status: 200 });
    }
    if (path.includes('/rest/v1/pending_checkouts?guest_key=eq.') && method === 'GET') {
      return new Response(JSON.stringify(state.pending && state.pending.status === 'open' ? [state.pending] : []), { status: 200 });
    }
    if (path.includes('/rest/v1/pending_checkouts?owner=eq.') && method === 'GET') {
      return new Response(JSON.stringify(state.pending && state.pending.status === 'open' && state.pending.owner ? [state.pending] : []), { status: 200 });
    }
    if (path.includes('/rest/v1/pending_checkouts?stripe_session_id=eq.') && method === 'GET') {
      return new Response(JSON.stringify(state.pending ? [state.pending] : []), { status: 200 });
    }
    if (path.endsWith('/rest/v1/pending_checkouts') && method === 'POST') {
      const row = JSON.parse(options.body);
      state.pending = { ...row, id: PENDING };
      return new Response(JSON.stringify([state.pending]), { status: 201 });
    }
    if (path.includes('/rest/v1/pending_checkouts?') && method === 'PATCH') {
      const patch = JSON.parse(options.body || '{}');
      if (state.pending) state.pending = { ...state.pending, ...patch };
      if (path.includes('signin_sent_at=is.null')) {
        if (opts.claimFails) return new Response('[]', { status: 200 });
        return new Response(JSON.stringify(state.pending ? [state.pending] : [{ id: PENDING }]), { status: 200 });
      }
      return new Response(null, { status: 204 });
    }
    if (path.includes('/rest/v1/projects?id=eq.') && method === 'GET') {
      return new Response(JSON.stringify(state.project ? [state.project] : []), { status: 200 });
    }
    if (path.endsWith('/rest/v1/projects') && method === 'POST') {
      const row = JSON.parse(options.body);
      state.project = { ...row };
      return new Response(JSON.stringify([state.project]), { status: 201 });
    }
    if (path.includes('/rest/v1/projects?id=eq.') && method === 'PATCH') {
      if (state.project) state.project.edit_until = JSON.parse(options.body).edit_until;
      return new Response(null, { status: 204 });
    }
    if (path.includes('/rest/v1/entitlements?stripe_session_id=')) {
      return new Response(JSON.stringify(state.entitlements), { status: 200 });
    }
    if (path.endsWith('/rest/v1/entitlements') && method === 'POST') {
      const row = JSON.parse(options.body);
      if (state.entitlements.some(item => item.stripe_session_id === row.stripe_session_id)) {
        return new Response('{}', { status: 409 });
      }
      state.entitlements.push({ ...row, id: 'e1' });
      return new Response(null, { status: 201 });
    }
    if (path.includes('api.stripe.com/v1/checkout/sessions') && method === 'POST') {
      state.stripeCreates.push(String(options.body));
      return new Response(JSON.stringify({ id: 'cs_test_guest', url: 'https://checkout.stripe.com/c/pay/cs_test_guest' }), { status: 200 });
    }
    if (path.includes('/v1/checkout/sessions/')) {
      return new Response(JSON.stringify(opts.session || paidGuestSession()), { status: 200 });
    }
    return new Response('{}', { status: 404 });
  };
  return { state, fetchImpl };
}

test('checkout origins allow apex, www, and local hosts only', () => {
  assert.equal(allowedCheckoutOrigin('https://tymhomes.com'), 'https://tymhomes.com');
  assert.equal(allowedCheckoutOrigin('https://www.tymhomes.com'), 'https://www.tymhomes.com');
  assert.equal(allowedCheckoutOrigin('https://evil.example'), '');
  assert.equal(allowedCheckoutOrigin('http://tymhomes.com'), '');
  assert.match(checkoutSuccessUrl('https://www.tymhomes.com', PROJECT), /^https:\/\/www\.tymhomes\.com\/layout-beta\/\?checkout=success/);
  assert.match(checkoutCancelUrl('https://tymhomes.com', PROJECT), /^https:\/\/tymhomes\.com\/layout-beta\/\?checkout=cancel/);
  assert.equal(layoutReturnUrl('https://www.tymhomes.com', PROJECT), 'https://www.tymhomes.com/layout-beta/?project_id=' + PROJECT);
  assert.equal(maskEmail('Buyer@Example.com'), 'b***@example.com');
});

test('unsigned checkout starts Stripe without a session and keeps the request origin', async () => {
  for (const origin of ['https://tymhomes.com', 'https://www.tymhomes.com']) {
    const { state, fetchImpl } = world();
    const res = await handleCheckout(new Request(origin + '/api/checkout', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ guestKey: GUEST, name: 'Kitchen', seed: { rooms: ['Kitchen'], tier: 'better' } })
    }), ENV, fetchImpl);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.url, 'https://checkout.stripe.com/c/pay/cs_test_guest');
    assert.equal(body.guestKey, GUEST);
    assert.equal(state.pending.owner, null);
    assert.equal(state.pending.guest_key, GUEST);
    assert.equal(state.pending.return_origin, origin);
    assert.equal(state.stripeCreates.length, 1);
    const stripeBody = state.stripeCreates[0];
    assert.equal(stripeBody.includes('customer_email'), false);
    assert.equal(stripeBody.includes('metadata%5Buser_id%5D'), false);
    assert.match(stripeBody, new RegExp('success_url=' + encodeURIComponent(origin + '/layout-beta/')));
    assert.match(stripeBody, /metadata%5Breturn_origin%5D=/);
    assert.equal(stripeBody.includes('dealer'), false);
    assert.equal(JSON.stringify(body).includes('dealer'), false);
  }
});

test('signed-in checkout still links the session to the current account', async () => {
  const { state, fetchImpl } = world({ signedIn: { id: USER, email: 'person@example.com' } });
  const res = await handleCheckout(new Request('https://www.tymhomes.com/api/checkout', {
    method: 'POST',
    headers: { authorization: 'Bearer token', 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Plan' })
  }), ENV, fetchImpl);
  assert.equal(res.status, 200);
  assert.equal(state.pending.owner, USER);
  assert.match(state.stripeCreates[0], /metadata%5Buser_id%5D=11111111-1111-4111-8111-111111111111/);
  assert.match(state.stripeCreates[0], /customer_email=person%40example.com/);
  assert.match(state.stripeCreates[0], /www\.tymhomes\.com/);
});

test('webhook creates a new user from the Stripe email, grants once, and sends one sign-in link', async () => {
  const session = paidGuestSession({ origin: 'https://www.tymhomes.com' });
  const { state, fetchImpl } = world({
    session,
    pending: {
      id: PENDING,
      owner: null,
      guest_key: GUEST,
      reserved_project_id: PROJECT,
      stripe_session_id: session.id,
      status: 'open',
      return_origin: 'https://www.tymhomes.com',
      signin_sent_at: null
    }
  });
  const payload = JSON.stringify({ type: 'checkout.session.completed', data: { object: session } });
  const header = await signStripePayload(payload, ENV.STRIPE_WEBHOOK_SECRET, Math.floor(Date.now() / 1000));
  const first = await handleWebhook(new Request('https://tymhomes.com/api/stripe-webhook', {
    method: 'POST',
    headers: { 'stripe-signature': header },
    body: payload
  }), ENV, fetchImpl);
  assert.equal(first.status, 200);
  assert.equal(state.createdUsers.length, 1);
  assert.equal(state.project.owner, OTHER);
  assert.equal(state.entitlements.length, 1);
  assert.equal(state.entitlements[0].owner, OTHER);
  assert.equal(state.otp.length, 1);
  assert.equal(state.otp[0].body.email, 'buyer@example.com');
  assert.match(state.otp[0].url, /redirect_to=/);
  assert.match(decodeURIComponent(state.otp[0].url), /https:\/\/www\.tymhomes\.com\/layout-beta\/\?project_id=/);
  assert.equal(JSON.stringify(state.entitlements[0]).includes('buyer@example.com'), false);

  const replay = await handleWebhook(new Request('https://tymhomes.com/api/stripe-webhook', {
    method: 'POST',
    headers: { 'stripe-signature': header },
    body: payload
  }), ENV, fetchImpl);
  assert.equal(replay.status, 200);
  assert.equal(state.entitlements.length, 1);
  assert.equal(state.createdUsers.length, 1);
  assert.equal(state.otp.length, 1);
});

test('webhook links an existing Supabase user and confirm works before or after the webhook', async () => {
  const session = paidGuestSession();
  const existing = world({
    session,
    users: [{ id: USER, email: 'buyer@example.com' }],
    pending: {
      id: PENDING,
      owner: null,
      guest_key: GUEST,
      reserved_project_id: PROJECT,
      stripe_session_id: session.id,
      status: 'open',
      return_origin: 'https://tymhomes.com',
      signin_sent_at: null
    }
  });
  const confirmFirst = await handleConfirm(new Request('https://tymhomes.com/api/checkout/confirm', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sessionId: session.id })
  }), ENV, existing.fetchImpl);
  assert.equal(confirmFirst.status, 200);
  const confirmed = await confirmFirst.json();
  assert.equal(confirmed.projectId, PROJECT);
  assert.equal(confirmed.needsSignIn, true);
  assert.equal(confirmed.signedIn, false);
  assert.equal(confirmed.emailHint, 'b***@example.com');
  assert.equal(existing.state.createdUsers.length, 0);
  assert.equal(existing.state.project.owner, USER);
  assert.equal(existing.state.otp.length, 1);

  const payload = JSON.stringify({ type: 'checkout.session.completed', data: { object: session } });
  const header = await signStripePayload(payload, ENV.STRIPE_WEBHOOK_SECRET, Math.floor(Date.now() / 1000));
  const webhook = await handleWebhook(new Request('https://www.tymhomes.com/api/stripe-webhook', {
    method: 'POST',
    headers: { 'stripe-signature': header },
    body: payload
  }), ENV, existing.fetchImpl);
  assert.equal(webhook.status, 200);
  assert.equal(existing.state.entitlements.length, 1);
  assert.equal(existing.state.otp.length, 1);

  const signed = world({
    session: paidGuestSession({ metadata: { project_id: PROJECT, user_id: USER, return_origin: 'https://tymhomes.com' } }),
    signedIn: { id: USER, email: 'buyer@example.com' },
    project: { id: PROJECT, owner: USER, edit_until: null },
    pending: {
      id: PENDING,
      owner: USER,
      reserved_project_id: PROJECT,
      stripe_session_id: 'cs_test_guest',
      status: 'open',
      return_origin: 'https://tymhomes.com',
      signin_sent_at: null
    }
  });
  const signedConfirm = await handleConfirm(new Request('https://www.tymhomes.com/api/checkout/confirm', {
    method: 'POST',
    headers: { authorization: 'Bearer token', 'content-type': 'application/json' },
    body: JSON.stringify({ sessionId: 'cs_test_guest' })
  }), ENV, signed.fetchImpl);
  const signedBody = await signedConfirm.json();
  assert.equal(signedConfirm.status, 200);
  assert.equal(signedBody.signedIn, true);
  assert.equal(signedBody.needsSignIn, false);
});

test('resend sends another sign-in link and confirm rejects a foreign signed-in account', async () => {
  const session = paidGuestSession();
  const paid = world({
    session,
    users: [{ id: USER, email: 'buyer@example.com' }],
    project: { id: PROJECT, owner: USER, edit_until: '2027-01-01T00:00:00Z' },
    pending: {
      id: PENDING,
      owner: USER,
      reserved_project_id: PROJECT,
      stripe_session_id: session.id,
      status: 'complete',
      return_origin: 'https://tymhomes.com',
      signin_sent_at: '2026-12-20T00:00:00Z'
    }
  });
  paid.state.entitlements.push({ id: 'e1', stripe_session_id: session.id, project_id: PROJECT, owner: USER, edit_until: '2027-01-01T00:00:00Z' });
  const resent = await handleResend(new Request('https://tymhomes.com/api/checkout/resend', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.9' },
    body: JSON.stringify({ sessionId: session.id })
  }), ENV, paid.fetchImpl, { limiter: createAttemptLimiter({ limit: 5, windowMs: 60000 }) });
  assert.equal(resent.status, 200);
  const resentBody = await resent.json();
  assert.equal(resentBody.sent, true);
  assert.equal(resentBody.emailHint, 'b***@example.com');
  assert.equal(paid.state.otp.length, 1);

  const other = world({
    session: paidGuestSession({ metadata: { project_id: PROJECT, user_id: USER, return_origin: 'https://tymhomes.com' } }),
    signedIn: { id: OTHER, email: 'other@example.com' },
    project: { id: PROJECT, owner: USER, edit_until: '2027-01-01T00:00:00Z' }
  });
  other.state.entitlements.push({ id: 'e1', stripe_session_id: session.id, project_id: PROJECT, owner: USER, edit_until: '2027-01-01T00:00:00Z' });
  const forbidden = await handleConfirm(new Request('https://tymhomes.com/api/checkout/confirm', {
    method: 'POST',
    headers: { authorization: 'Bearer token', 'content-type': 'application/json' },
    body: JSON.stringify({ sessionId: session.id })
  }), ENV, other.fetchImpl);
  assert.equal(forbidden.status, 403);
});

test('checkout session helper refuses an unknown origin', async () => {
  const bad = await createCheckoutSession({
    env: { STRIPE_SECRET_KEY: 'sk_test_123' },
    fetchImpl: async () => { throw new Error('stripe should not be called'); },
    priceCents: 2900,
    projectId: PROJECT,
    origin: 'https://evil.example',
    name: 'Plan',
    seed: { rooms: [], tier: '' }
  });
  assert.ok(bad.error);
});
