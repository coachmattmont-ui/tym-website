import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { applyAnalytics } from './analytics.js';
import { lockedDashboardResponse } from './dashboard-gate.js';
import { onRequest } from '../_middleware.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const script = fs.readFileSync(path.join(root, 'assets/analytics.js'), 'utf8');

function htmlFiles(dir = root) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === '.git' || entry.name === 'node_modules') return [];
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return htmlFiles(full);
    return entry.name.endsWith('.html') ? [full] : [];
  });
}

function browser(href = 'https://tymhomes.com/', cookie = '', referrer = '') {
  const listeners = {};
  const document = {
    cookie, referrer,
    addEventListener(name, fn) { (listeners['document:' + name] ||= []).push(fn); },
  };
  const window = {
    addEventListener(name, fn) { (listeners['window:' + name] ||= []).push(fn); },
  };
  const context = vm.createContext({ window, document, location: new URL(href), URL, URLSearchParams });
  vm.runInContext(script, context);
  return {
    window, document,
    calls: () => Array.from(window.dataLayer, (x) => Array.from(x)),
    events: () => Array.from(window.dataLayer, (x) => Array.from(x)).filter((x) => x[0] === 'event'),
    fire(target, name, event) { for (const fn of listeners[target + ':' + name] || []) fn(event); },
  };
}

test('every HTML page and the locked dashboard receive one GA tag', async () => {
  const files = htmlFiles();
  assert.ok(files.length > 0);
  for (const file of files) {
    const html = applyAnalytics(fs.readFileSync(file, 'utf8'));
    assert.equal((html.match(/googletagmanager\.com\/gtag\/js\?id=G-C44FWQVXVS/g) || []).length, 1, file);
    assert.equal((html.match(/id="tym-analytics"/g) || []).length, 1, file);
    assert.ok(html.indexOf('id="tym-analytics"') < html.indexOf('gtag(\'config\''), file);
    assert.equal(applyAnalytics(html), html, file);
  }
  const locked = await lockedDashboardResponse(new Request('https://tymhomes.com/funnels/'), {}).text();
  assert.match(applyAnalytics(locked, '/funnels/'), /id="tym-analytics"/);

  const response = await onRequest({
    request: new Request('https://tymhomes.com/club-shop/'),
    env: { CF_PAGES_COMMIT_SHA: 'abcdef123' },
    next: async () => new Response(fs.readFileSync(path.join(root, 'club-shop/index.html'), 'utf8'), {
      headers: { 'content-type': 'text/html' },
    }),
  });
  const served = await response.text();
  assert.match(served, /\/assets\/analytics\.js\?v=abcdef1/);
  assert.match(served, /G-C44FWQVXVS/);
});

test('lead, phone and text events contain page paths and no personal data', () => {
  const b = browser('https://tymhomes.com/not-a-fit/?name=Ada&email=ada%40example.com&utm_source=meta');
  b.window.tymTrackLead('quote_request');
  for (const href of ['tel:+18017831958', 'SMS:+18017831958', 'mailto:design@tymhomes.com', '/learn/']) {
    const link = { nodeType: 1, closest: () => link, getAttribute: () => href };
    b.fire('document', 'click', { target: { nodeType: 1, closest: () => link } });
  }
  const events = b.events();
  assert.deepEqual(events.map((e) => e[1]), ['generate_lead', 'phone_click', 'text_click']);
  assert.equal(events[0][2].form_name, 'quote_request');
  for (const e of events) assert.equal(e[2].page, '/not-a-fit/');
  const all = JSON.stringify(b.calls());
  assert.doesNotMatch(all, /Ada|ada%40|8017831958/);
  assert.match(all, /utm_source=meta/);
});

test('preview, internal pages and opted-in browsers are marked internal', () => {
  for (const b of [
    browser('https://branch.tym-website.pages.dev/'),
    browser('https://tymhomes.com/funnels/'),
    browser('https://tymhomes.com/', 'tym_internal=1'),
    browser('https://tymhomes.com/?tym_internal=1'),
  ]) {
    b.window.tymTrackLead('theater_quote');
    assert.equal(b.events()[0][2].traffic_type, 'internal');
  }
  const normal = browser();
  normal.window.tymTrackLead('theater_quote');
  assert.equal(normal.events()[0][2].traffic_type, undefined);
});

test('native Kit guide submission is tracked without changing the submission', () => {
  const b = browser('https://tymhomes.com/free-bundle/');
  const form = (action) => ({ getAttribute: () => action });
  const event = {
    target: form('https://app.kit.com/forms/9445280/subscriptions'),
    defaultPrevented: false,
    preventDefault() { throw new Error('must not prevent submission'); },
  };
  b.fire('window', 'submit', event);
  b.fire('window', 'submit', { target: form('/learn/'), defaultPrevented: false });
  b.fire('window', 'submit', { target: form(''), defaultPrevented: false });
  assert.equal(b.events().length, 1);
  assert.equal(b.events()[0][2].form_name, 'free_bundle');
  assert.equal(b.events()[0][2].lead_type, 'download');
});
