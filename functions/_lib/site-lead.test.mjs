import assert from 'node:assert/strict';
import test from 'node:test';
import { handleSiteLead, kitFieldsFor, cleanSiteLead } from './site-lead.js';

const SLACK = 'https://hooks.slack.test/services/T/B/secret-path';
const QUO = 'https://quo.example/automations/webhook/followup';

function env(extra = {}) {
  return { SLACK_LEADS_WEBHOOK_URL: SLACK, KIT_API_KEY: 'kit_key', ...extra };
}

function request(body, origin = 'https://tymhomes.com') {
  return new Request('https://tymhomes.com/api/site-lead', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify(body)
  });
}

function utahBody(extra = {}) {
  return {
    form: 'utah-theater',
    name: 'TEST Jarvis',
    email: 'jarvis+utahtest@tymhomes.com',
    phone: '8015550100',
    city: 'Draper',
    notes: 'TEST lead',
    wired: 'yes',
    ready: 'yes',
    gear: 'none',
    when: 'asap',
    ...extra
  };
}

function capture(kitOk = true) {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url: String(url), body: options.body, headers: options.headers || {} });
    if (String(url).startsWith('https://api.kit.com/v4/subscribers')) {
      if (!kitOk) return new Response('no', { status: 500 });
      return new Response(JSON.stringify({ subscriber: { id: 99, state: 'active' } }), { status: 200 });
    }
    if (String(url) === 'https://api.kit.com/v4/tags') {
      return new Response(JSON.stringify({ tag: { id: 7, name: 'source-utah-home-theater' } }), { status: 200 });
    }
    if (String(url).startsWith('https://api.kit.com/v4/tags/')) {
      return new Response(JSON.stringify({ subscriber: { id: 99 } }), { status: 200 });
    }
    return new Response('ok', { status: 200 });
  };
  return { calls, fetchImpl };
}

test('Utah theater lead alerts Slack with the Utah label and upserts an active Kit subscriber', async () => {
  const { calls, fetchImpl } = capture();
  const res = await handleSiteLead(request(utahBody()), env(), { fetch: fetchImpl, limiter: () => ({ ok: true }) });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.alerted, true);
  assert.equal(body.kit, true);
  assert.equal(calls[0].url, SLACK);
  assert.match(calls[0].body, /New Utah home theater lead/);
  assert.match(calls[0].body, /jarvis\+utahtest@tymhomes.com/);
  assert.match(calls[0].body, /TEST Jarvis/);
  const kit = JSON.parse(calls[1].body);
  assert.equal(kit.state, 'active');
  assert.equal(kit.email_address, 'jarvis+utahtest@tymhomes.com');
  assert.equal(kit.fields.source, 'Utah Home Theater Installation');
  assert.equal(kit.fields.phone, '8015550100');
  assert.equal(kit.fields.zip, 'Draper');
  assert.match(kit.fields.quote_details, /Wired: Yes/);
  assert.equal(calls.some((call) => call.url.includes('/forms/')), false);
});

test('a Kit failure still alerts and still returns success', async () => {
  const { calls, fetchImpl } = capture(false);
  const warns = [];
  const orig = console.warn;
  console.warn = (msg) => warns.push(String(msg));
  try {
    const res = await handleSiteLead(request(utahBody()), env(), { fetch: fetchImpl, limiter: () => ({ ok: true }) });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.alerted, true);
    assert.equal(body.kit, false);
    assert.equal(calls[0].url, SLACK);
    assert.match(warns.join('\n'), /Kit subscriber upsert failed/);
  } finally {
    console.warn = orig;
  }
});

test('landscape and theater-quote leads keep their own labels', async () => {
  const landscape = capture();
  const landRes = await handleSiteLead(request({
    form: 'utah-landscape',
    name: 'Ada',
    email: 'ada@example.com',
    phone: '8015550123',
    city: 'Lehi',
    notes: 'Patio',
    wired: 'yes',
    ready: 'yes',
    gear: 'none',
    when: 'asap'
  }), env(), { fetch: landscape.fetchImpl, limiter: () => ({ ok: true }) });
  assert.equal(landRes.status, 200);
  assert.match(landscape.calls[0].body, /New Utah landscape speakers lead/);

  const quote = capture();
  const quoteRes = await handleSiteLead(request({
    form: 'theater-quote',
    name: 'Ada',
    email: 'ada@example.com',
    phone: '8015550123',
    ready: 'yes',
    budget: '10-25k',
    stage: 'planning'
  }), env(), { fetch: quote.fetchImpl, limiter: () => ({ ok: true }) });
  assert.equal(quoteRes.status, 200);
  assert.match(quote.calls[0].body, /New theater lead/);
  assert.match(quote.calls[0].body, /Theater Warm-Up/);
  const packed = kitFieldsFor(cleanSiteLead({
    form: 'theater-quote',
    name: 'Ada',
    email: 'ada@example.com',
    phone: '8015550123',
    ready: 'yes',
    budget: '50k-plus',
    stage: 'ready'
  }));
  assert.equal(packed.formId, '9802203');
  assert.equal(packed.source, 'Theater Qualified');
});

test('a filled honeypot returns success without alerting or writing to Kit', async () => {
  const { calls, fetchImpl } = capture();
  const res = await handleSiteLead(request(utahBody({ website: 'https://spam.test' })), env(), {
    fetch: fetchImpl,
    limiter: () => ({ ok: true })
  });
  assert.equal(res.status, 200);
  assert.equal(calls.length, 0);
});

test('a missing alert destination does not report success', async () => {
  const { calls, fetchImpl } = capture();
  const warns = [];
  const orig = console.warn;
  console.warn = (msg) => warns.push(String(msg));
  try {
    const res = await handleSiteLead(request(utahBody()), { KIT_API_KEY: 'kit_key' }, {
      fetch: fetchImpl,
      limiter: () => ({ ok: true })
    });
    assert.equal(res.status, 502);
    assert.equal(calls.length, 0);
    assert.match(warns.join('\n'), /No Quo or Slack destination configured/);
  } finally {
    console.warn = orig;
  }
});

test('Quo is preferred when both follow-up settings are present', async () => {
  const { calls, fetchImpl } = capture();
  const res = await handleSiteLead(request(utahBody()), env({
    QUO_FOLLOWUP_WEBHOOK_URL: QUO,
    QUO_FOLLOWUP_WEBHOOK_SECRET: 'quo_secret'
  }), { fetch: fetchImpl, limiter: () => ({ ok: true }) });
  assert.equal(res.status, 200);
  assert.equal(calls[0].url, QUO);
  assert.equal(calls.some((call) => call.url === SLACK), false);
});
