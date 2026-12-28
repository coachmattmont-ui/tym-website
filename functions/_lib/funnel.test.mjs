import assert from 'node:assert/strict';
import test from 'node:test';
import { EVENT_NAMES, cleanEvent, handleEvent } from './events.js';
import { aggregateFunnels, cleanRange, denverMidnightMs, pathOnly, rangeStartIso } from './funnel-stats.js';
import { handleFunnelStats } from '../api/funnel-stats.js';
import { DASHBOARD_COOKIE, signDashboardCookie } from './dashboard-auth.js';
import { handleWebhook } from '../api/stripe-webhook.js';
import { signStripePayload } from './billing.js';

const NEW_NAMES = [
  'page_view',
  'cta_layout_click',
  'cta_design_call_click',
  'cta_skool_click',
  'layout_purchase_completed',
  'call_booked'
];

test('event allowlist keeps the old names and accepts the funnel names', async () => {
  for (const name of [
    'hero_cta_click',
    'instant_quote_completed',
    'layout_checkout_started',
    'pdf_download',
    'ds_cta_click',
    ...NEW_NAMES
  ]) {
    assert.equal(EVENT_NAMES.includes(name), true, name);
    assert.equal(cleanEvent({ name, path: '/layout/' }).name, name);
  }
  assert.equal(cleanEvent({ name: 'not_a_real_event', path: '/' }).name, '');

  let posted = null;
  const res = await handleEvent(new Request('https://tymhomes.com/api/event', {
    method: 'POST',
    body: JSON.stringify({ name: 'page_view', path: '/guides/', extra: true })
  }), {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-secret'
  }, {
    limiter: () => ({ ok: true }),
    fetch: async (_url, options) => {
      posted = JSON.parse(options.body);
      return new Response(null, { status: 201 });
    }
  });
  assert.equal(res.status, 200);
  assert.deepEqual(posted, { name: 'page_view', variant: null, path: '/guides/' });
});

test('funnel aggregation math counts steps, conversion, and top pages', () => {
  const rows = [
    { name: 'page_view', path: '/layout-beta/' },
    { name: 'page_view', path: '/layout/' },
    { name: 'page_view', path: '/layout-beta/?buy=1' },
    { name: 'cta_layout_click', path: '/' },
    { name: 'layout_checkout_started', path: '/layout-beta/' },
    { name: 'layout_purchase_completed', path: '/layout/' },
    { name: 'page_view', path: '/design-service/' },
    { name: 'page_view', path: '/theater/' },
    { name: 'page_view', path: '/home-theater-surround-sound/dolby-atmos/' },
    { name: 'page_view', path: '/work-with-us/' },
    { name: 'cta_design_call_click', path: '/theater/' },
    { name: 'ds_cta_click', path: '/quote-tool/?ds=call' },
    { name: 'call_booked', path: '/call-booked/' },
    { name: 'page_view', path: '/learn/what-to-prewire-smart-home/' },
    { name: 'page_view', path: '/guides/' },
    { name: 'pdf_download', path: '/guides/' },
    { name: 'cta_skool_click', path: '/learn/what-to-prewire-smart-home/' },
    { name: 'cta_layout_click', path: '/guides/' },
    { name: 'page_view', path: '/quote-tool/' },
    { name: 'instant_quote_completed', path: '/quote-tool/' }
  ];
  const stats = aggregateFunnels(rows);
  const layout = stats.funnels.find((f) => f.id === 'layout');
  assert.equal(layout.steps[0].count, 3);
  assert.equal(layout.steps[1].count, 3);
  assert.equal(layout.steps[2].count, 1);
  assert.equal(layout.steps[1].stepPct, 100);
  assert.equal(layout.steps[2].stepPct, 33.3);
  assert.equal(layout.steps[2].overallPct, 33.3);

  const call = stats.funnels.find((f) => f.id === 'call');
  assert.equal(call.steps[0].count, 4);
  assert.equal(call.steps[1].count, 2);
  assert.equal(call.steps[2].count, 1);
  assert.equal(call.steps[2].overallPct, 25);

  const prewire = stats.funnels.find((f) => f.id === 'prewire');
  assert.equal(prewire.steps[0].count, 2);
  assert.equal(prewire.steps[1].count, 1);
  assert.equal(prewire.steps[2].count, 2);

  const quote = stats.funnels.find((f) => f.id === 'quote');
  assert.equal(quote.steps[0].count, 1);
  assert.equal(quote.steps[1].count, 1);
  assert.equal(quote.steps[1].overallPct, 100);

  assert.equal(stats.topPages[0].path, '/layout-beta/');
  assert.equal(stats.topPages[0].count, 2);
  assert.equal(stats.topPages.some((row) => row.path === '/layout/' && row.count === 1), true);
  assert.equal(stats.topClicks.some((row) => row.name === 'cta_layout_click' && row.count === 2), true);
  assert.equal(pathOnly('/layout'), '/layout/');
  assert.equal(pathOnly('/layout-beta'), '/layout-beta/');
  assert.equal(cleanRange('nope'), '30d');
});

test('today uses the America/Denver day boundary', () => {
  const noonUtc = Date.parse('2026-12-26T19:00:00.000Z');
  const midnight = denverMidnightMs(noonUtc);
  assert.equal(new Date(midnight).toISOString(), '2026-12-26T07:00:00.000Z');
  assert.equal(rangeStartIso('today', noonUtc), '2026-12-26T07:00:00.000Z');
  assert.equal(rangeStartIso('all', noonUtc), null);
});

test('funnel stats stay locked without a valid dashboard cookie', async () => {
  const env = {
    FUNNEL_DASHBOARD_PIN: '2468',
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'service'
  };
  const fetchImpl = async () => new Response(JSON.stringify([
    { name: 'page_view', path: '/quote-tool/', created_at: '2026-12-26T18:00:00Z' }
  ]), { status: 200 });

  const locked = await handleFunnelStats(
    new Request('https://tymhomes.com/api/funnel-stats?range=7d'),
    env,
    { fetch: fetchImpl }
  );
  assert.equal(locked.status, 401);
  assert.equal(locked.headers.get('cache-control'), 'no-store');
  assert.equal(locked.headers.get('x-robots-tag'), 'noindex, nofollow');
  const lockedBody = await locked.json();
  assert.equal(lockedBody.unlocked, false);
  assert.equal(lockedBody.funnels, undefined);

  const unset = await handleFunnelStats(
    new Request('https://tymhomes.com/api/funnel-stats?range=7d'),
    { SUPABASE_URL: env.SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: env.SUPABASE_SERVICE_ROLE_KEY },
    { fetch: fetchImpl }
  );
  assert.equal(unset.status, 503);

  const token = await signDashboardCookie('2468');
  for (const range of ['today', '7d', '30d', 'all']) {
    const res = await handleFunnelStats(
      new Request('https://tymhomes.com/api/funnel-stats?range=' + range, {
        headers: { cookie: DASHBOARD_COOKIE + '=' + token }
      }),
      env,
      { fetch: fetchImpl }
    );
    assert.equal(res.status, 200, range);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow');
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.unlocked, true);
    assert.equal(body.range, range);
    assert.equal(body.funnels.find((f) => f.id === 'quote').steps[0].count, 1);
  }

  const post = await handleFunnelStats(new Request('https://tymhomes.com/api/funnel-stats', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ pin: '2468', stats: true })
  }), env);
  assert.equal(post.status, 405);
  assert.equal(post.headers.get('cache-control'), 'no-store');
  assert.equal(post.headers.get('x-robots-tag'), 'noindex, nofollow');
});

test('paid webhook records a layout purchase without failing the grant', async () => {
  const events = [];
  const env = {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_ANON_KEY: 'anon',
    SUPABASE_SERVICE_ROLE_KEY: 'service',
    STRIPE_SECRET_KEY: 'sk_test_123',
    STRIPE_WEBHOOK_SECRET: 'whsec_test'
  };
  const session = {
    id: 'cs_test_sale',
    mode: 'payment',
    payment_status: 'paid',
    amount_total: 2900,
    currency: 'usd',
    customer_email: 'ash@example.com',
    customer_details: { name: 'Ashraf Halim', email: 'ash@example.com' },
    metadata: { project_id: '22222222-2222-4222-8222-222222222222', user_id: '11111111-1111-4111-8111-111111111111' }
  };
  const fetchImpl = async (url, options = {}) => {
    const path = String(url);
    if (path.endsWith('/rest/v1/events') && options.method === 'POST') {
      events.push(JSON.parse(options.body));
      return new Response(null, { status: 201 });
    }
    if (path.includes('/rest/v1/projects?id=eq.') && (!options.method || options.method === 'GET')) {
      return new Response(JSON.stringify([{ id: session.metadata.project_id, owner: session.metadata.user_id, edit_until: null }]), { status: 200 });
    }
    if (path.includes('/rest/v1/entitlements?stripe_session_id=')) {
      return new Response(JSON.stringify([]), { status: 200 });
    }
    if (path.endsWith('/rest/v1/entitlements') && options.method === 'POST') {
      return new Response(null, { status: 201 });
    }
    if (path.includes('/rest/v1/projects?id=eq.') && options.method === 'PATCH') return new Response(null, { status: 204 });
    if (path.includes('/rest/v1/pending_checkouts')) return new Response(null, { status: 204 });
    if (path.includes('/auth/v1/')) return new Response(JSON.stringify({}), { status: 200 });
    return new Response('{}', { status: 404 });
  };
  const payload = JSON.stringify({ type: 'checkout.session.completed', data: { object: session } });
  const header = await signStripePayload(payload, env.STRIPE_WEBHOOK_SECRET, Math.floor(Date.now() / 1000));
  const res = await handleWebhook(new Request('https://tymhomes.com/api/stripe-webhook', {
    method: 'POST',
    headers: { 'stripe-signature': header },
    body: payload
  }), env, fetchImpl);
  assert.equal(res.status, 200);
  assert.equal(events.length, 1);
  assert.deepEqual(events[0], { name: 'layout_purchase_completed', variant: null, path: '/layout/' });

  const flaky = async (url, options) => {
    if (String(url).endsWith('/rest/v1/events')) throw new Error('events down');
    return fetchImpl(url, options);
  };
  const stillOk = await handleWebhook(new Request('https://tymhomes.com/api/stripe-webhook', {
    method: 'POST',
    headers: { 'stripe-signature': header },
    body: payload
  }), env, flaky);
  assert.equal(stillOk.status, 200);
});
