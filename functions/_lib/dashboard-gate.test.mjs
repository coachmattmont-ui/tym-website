import assert from 'node:assert/strict';
import test from 'node:test';
import { handleEvent } from './events.js';
import {
  DASHBOARD_COOKIE,
  dashboardPin,
  dashboardPinConfigured,
  pinMatches,
  requestIsUnlocked,
  signDashboardCookie,
  verifyDashboardCookie
} from './dashboard-auth.js';
import {
  dashboardLockHtml,
  gateDashboardRequest,
  isProtectedDashboardPath
} from './dashboard-gate.js';
import { handleDashboardUnlock } from '../api/dashboard-unlock.js';
import { onRequest } from '../_middleware.js';

const PIN = '2468';
const ENV = { FUNNEL_DASHBOARD_PIN: PIN };

function htmlNext(label) {
  return async () => new Response(label, {
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8' }
  });
}

function jsonNext(label) {
  return async () => new Response(JSON.stringify({ secret: label }), {
    status: 200,
    headers: { 'content-type': 'application/json; charset=utf-8' }
  });
}

test('dashboard PIN is the dedicated 4-digit Pages variable', async () => {
  assert.equal(dashboardPin({}), '');
  assert.equal(dashboardPin({ FUNNEL_DASHBOARD_PIN: ' 2468 ' }), PIN);
  assert.equal(dashboardPin({ FUNNEL_DASHBOARD_PIN: '24680' }), '');
  assert.equal(dashboardPin({ FUNNEL_DASHBOARD_PIN: 'abcd' }), '');
  assert.equal(dashboardPin({ YT_TEST_ACCESS_CODE: PIN }), '');
  assert.equal(dashboardPinConfigured(ENV), true);
  assert.equal(await pinMatches(PIN, ENV), true);
  assert.equal(await pinMatches('0000', ENV), false);
  assert.equal(await pinMatches('2468', {}), false);

  const now = Date.parse('2026-12-26T18:00:00.000Z');
  const token = await signDashboardCookie(PIN, now);
  assert.equal(await verifyDashboardCookie(PIN, token, now), true);
  assert.equal(await verifyDashboardCookie('0000', token, now), false);
  assert.equal(await verifyDashboardCookie(PIN, token, now + 31 * 24 * 60 * 60 * 1000), false);

  const locked = await requestIsUnlocked(new Request('https://tymhomes.com/content/'), ENV, now);
  assert.equal(locked, false);
  const unlocked = await requestIsUnlocked(
    new Request('https://tymhomes.com/funnels/', { headers: { cookie: DASHBOARD_COOKIE + '=' + token } }),
    ENV,
    now
  );
  assert.equal(unlocked, true);
});

test('protected paths cover both dashboards and their data, not public routes', () => {
  for (const path of [
    '/content',
    '/content/',
    '/content/index.html',
    '/content/schedule.json',
    '/content/metrics.json',
    '/funnels',
    '/funnels/',
    '/funnels-m9k4x7/',
    '/api/funnel-stats'
  ]) {
    assert.equal(isProtectedDashboardPath(path), true, path);
  }
  for (const path of ['/', '/api/event', '/api/dashboard-unlock', '/layout/', '/layout-beta/', '/club-shop/', '/guides/']) {
    assert.equal(isProtectedDashboardPath(path), false, path);
  }
});

test('locked dashboards hide HTML and JSON until the shared cookie is present', async () => {
  const secretHtml = htmlNext('CONTENT BOARD SECRET');
  const secretJson = jsonNext('metrics');

  const lockedPage = await gateDashboardRequest(
    new Request('https://tymhomes.com/content/'),
    ENV,
    secretHtml
  );
  assert.equal(lockedPage.status, 200);
  const lockHtml = await lockedPage.text();
  assert.match(lockHtml, /inputmode="numeric"/);
  assert.match(lockHtml, /maxlength="4"/);
  assert.match(lockHtml, /noindex, nofollow/);
  assert.equal(lockHtml.includes('CONTENT BOARD SECRET'), false);
  assert.equal(lockedPage.headers.get('x-robots-tag'), 'noindex, nofollow');

  const lockedJson = await gateDashboardRequest(
    new Request('https://tymhomes.com/content/metrics.json'),
    ENV,
    secretJson
  );
  assert.equal(lockedJson.status, 401);
  const lockedBody = await lockedJson.json();
  assert.equal(lockedBody.secret, undefined);
  assert.equal(lockedBody.unlocked, false);

  const unsetJson = await gateDashboardRequest(
    new Request('https://tymhomes.com/api/funnel-stats'),
    {},
    secretJson
  );
  assert.equal(unsetJson.status, 503);

  const token = await signDashboardCookie(PIN);
  const cookie = { cookie: DASHBOARD_COOKIE + '=' + token };
  const openContent = await gateDashboardRequest(
    new Request('https://tymhomes.com/content/', { headers: cookie }),
    ENV,
    secretHtml
  );
  assert.equal(await openContent.text(), 'CONTENT BOARD SECRET');

  const openFunnels = await gateDashboardRequest(
    new Request('https://tymhomes.com/funnels/', { headers: cookie }),
    ENV,
    htmlNext('FUNNEL DASHBOARD')
  );
  assert.equal(await openFunnels.text(), 'FUNNEL DASHBOARD');

  const openMetrics = await gateDashboardRequest(
    new Request('https://tymhomes.com/content/metrics.json', { headers: cookie }),
    ENV,
    secretJson
  );
  assert.equal(openMetrics.status, 200);
  assert.equal((await openMetrics.json()).secret, 'metrics');

  const publicPage = await gateDashboardRequest(
    new Request('https://tymhomes.com/'),
    ENV,
    htmlNext('PUBLIC HOME')
  );
  assert.equal(await publicPage.text(), 'PUBLIC HOME');
});

test('unlock endpoint sets a shared HttpOnly cookie for both dashboards', async () => {
  const bad = await handleDashboardUnlock(new Request('https://tymhomes.com/api/dashboard-unlock', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ pin: '0000' })
  }), ENV, { limiter: () => ({ ok: true }) });
  assert.equal(bad.status, 401);

  const unset = await handleDashboardUnlock(new Request('https://tymhomes.com/api/dashboard-unlock', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ pin: PIN })
  }), {}, { limiter: () => ({ ok: true }) });
  assert.equal(unset.status, 503);

  const unlock = await handleDashboardUnlock(new Request('https://tymhomes.com/api/dashboard-unlock', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ pin: PIN })
  }), ENV, { limiter: () => ({ ok: true }) });
  assert.equal(unlock.status, 200);
  const setCookie = unlock.headers.get('set-cookie');
  assert.match(setCookie, /tym_dash=/);
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /SameSite=Lax/);
  assert.match(setCookie, /Secure/);
  assert.match(setCookie, /Path=\//);
  const body = await unlock.json();
  assert.equal(body.unlocked, true);

  const token = setCookie.split(';')[0].split('=')[1];
  const status = await handleDashboardUnlock(new Request('https://tymhomes.com/api/dashboard-unlock', {
    headers: { cookie: DASHBOARD_COOKIE + '=' + token }
  }), ENV);
  assert.equal((await status.json()).unlocked, true);
});

test('middleware leaves public pages and event tracking open', async () => {
  const home = await onRequest({
    request: new Request('https://tymhomes.com/'),
    env: ENV,
    next: htmlNext('<html>public home</html>')
  });
  assert.equal(home.status, 200);
  assert.match(await home.text(), /public home/);

  const locked = await onRequest({
    request: new Request('https://tymhomes.com/funnels/'),
    env: ENV,
    next: htmlNext('<html>funnel secret</html>')
  });
  const lockedHtml = await locked.text();
  assert.match(lockedHtml, /Enter PIN/);
  assert.equal(lockedHtml.includes('funnel secret'), false);

  let posted = null;
  const event = await handleEvent(new Request('https://tymhomes.com/api/event', {
    method: 'POST',
    body: JSON.stringify({ name: 'page_view', path: '/guides/' })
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
  assert.equal(event.status, 200);
  assert.deepEqual(posted, { name: 'page_view', variant: null, path: '/guides/' });
});

test('lock screen stays noindex and asks for a 4-digit PIN', () => {
  const html = dashboardLockHtml(true);
  assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
  assert.match(html, /inputmode="numeric"/);
  assert.match(html, /\/api\/dashboard-unlock/);
  const unset = dashboardLockHtml(false);
  assert.match(unset, /FUNNEL_DASHBOARD_PIN/);
});
