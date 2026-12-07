import assert from 'node:assert/strict';
import test from 'node:test';
import { onRequest } from '../api/tz-lead-webhook.js';
import { TZ_FORMS, formatTzLead, handleTzLead } from './kit-lead.js';

const TOKEN = 'test-token';
const SLACK = 'https://hooks.slack.test/services/T/B/tz-secret-path';
const TYM_SLACK = 'https://hooks.slack.test/services/T/B/tym-secret-path';

function env(extra = {}) {
  return {
    KIT_WEBHOOK_TOKEN: TOKEN,
    SLACK_TZ_LEADS_WEBHOOK_URL: SLACK,
    SLACK_LEADS_WEBHOOK_URL: TYM_SLACK,
    KIT_API_KEY: 'kit_key',
    ...extra
  };
}

function person(fields = {}, extra = {}) {
  return {
    id: 88,
    first_name: 'Jordan',
    email_address: 'jordan@example.com',
    fields,
    ...extra
  };
}

function request(method, token, body, form = '9699907') {
  const query = new URLSearchParams();
  if (token != null) query.set('token', token);
  if (form != null) query.set('form', form);
  return new Request('https://tymhomes.com/api/tz-lead-webhook?' + query.toString(), {
    method,
    headers: { 'content-type': 'application/json' },
    body: body == null ? undefined : JSON.stringify(body)
  });
}

test('each Training Zone form has its own header', () => {
  const expected = {
    '9699907': ':clipboard: New Lead - 90 Day Shot Program',
    '9866441': 'New Lead - Shot Camp',
    '9451557': 'New Academy phone call request',
    '9451552': 'New Academy waiting list signup'
  };
  for (const [id, header] of Object.entries(expected)) {
    assert.equal(TZ_FORMS[id].header, header);
    const text = formatTzLead({
      form: id,
      subscriber: person({ phone_number: '8015550199' })
    }).text;
    assert.equal(text.startsWith(header + '\n'), true);
    assert.equal(text.includes('New theater lead'), false);
    assert.equal(text.includes('New Quote Tool lead'), false);
  }
  const unknown = formatTzLead({ form: '111', subscriber: person() });
  assert.equal(unknown.text.startsWith('New Training Zone signup\n'), true);
  assert.match(unknown.text, /Form: 111$/);
});

test('90 Day Shot Program matches the Zapier field order', () => {
  const text = formatTzLead({
    form: '9699907',
    subscriber: person({
      phone_number: '8015550100',
      athlete_s_grade: '10th',
      best_time_to_call: 'After 5pm'
    })
  }).text;
  assert.equal(text, [
    ':clipboard: New Lead - 90 Day Shot Program',
    'Name: Jordan',
    'Email: jordan@example.com',
    'Phone: (801) 555-0100',
    "Athlete's Grade: 10th",
    'Best Time to Call: After 5pm',
    'Form: 90 Day Shot Program'
  ].join('\n'));
});

test('present Training Zone fields render and blank ones are left out', () => {
  const text = formatTzLead({
    form: '9866441',
    subscriber: person({
      athlete_s_name: 'Jordan Lee',
      parents_name: 'Sam Lee',
      sport_of_interest: 'Basketball',
      "Athlete's Grade": '8th'
    })
  }).text;
  assert.equal(text, [
    'New Lead - Shot Camp',
    'Name: Jordan',
    'Email: jordan@example.com',
    "Athlete's Name: Jordan Lee",
    'Parents Name: Sam Lee',
    "Athlete's Grade: 8th",
    'Sport of Interest: Basketball',
    'Form: Shot Camp'
  ].join('\n'));
  assert.equal(text.includes('Phone:'), false);
  assert.equal(text.includes('Best Time to Call:'), false);

  const academy = formatTzLead({
    form: '9451557',
    subscriber: person({ phone_number: '8015550100', best_time_to_call: 'Weekday mornings' })
  }).text;
  assert.match(academy, /^New Academy phone call request\n/);
  assert.match(academy, /Phone: \(801\) 555-0100/);
  assert.match(academy, /Best Time to Call: Weekday mornings/);
  assert.match(academy, /Form: Academy Phone Call$/);

  const waiting = formatTzLead({ form: '9451552', subscriber: person({ parents_name: 'Sam Lee' }) });
  assert.match(waiting.text, /^New Academy waiting list signup\n/);
  assert.match(waiting.text, /Parents Name: Sam Lee/);
  assert.match(waiting.text, /Form: Academy Waiting List$/);
});

test('a Training Zone name cannot ping the channel', () => {
  const text = formatTzLead({
    form: '9699907',
    subscriber: person({}, { first_name: '<!channel>' })
  }).text;
  assert.equal(text.includes('<!channel>'), false);
  assert.equal(text.includes('&lt;!channel&gt;'), true);
});

test('missing Training Zone Slack webhook returns 200 and does not post', async () => {
  const warns = [];
  const orig = console.warn;
  console.warn = (msg) => warns.push(String(msg));
  const calls = [];
  try {
    const res = await handleTzLead(
      request('POST', TOKEN, { subscriber: person({ athlete_s_grade: '10th' }) }, '9699907'),
      { KIT_WEBHOOK_TOKEN: TOKEN, SLACK_LEADS_WEBHOOK_URL: TYM_SLACK, KIT_API_KEY: 'kit_key' },
      async (url) => { calls.push(String(url)); return new Response('ok'); }
    );
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.posted, 0);
    assert.equal(body.reason, 'slack_not_configured');
    assert.equal(calls.length, 0);
    assert.match(warns.join('\n'), /SLACK_TZ_LEADS_WEBHOOK_URL is not set/);
    assert.equal(warns.join('\n').includes(TOKEN), false);
    assert.equal(warns.join('\n').includes('tz-secret-path'), false);
    assert.equal(warns.join('\n').includes('kit_key'), false);

    warns.length = 0;
    const insecure = await handleTzLead(
      request('POST', TOKEN, { subscriber: person() }, '9699907'),
      { KIT_WEBHOOK_TOKEN: TOKEN, SLACK_TZ_LEADS_WEBHOOK_URL: 'http://hooks.slack.test/services/T/B/tz-secret-path' },
      async (url) => { calls.push(String(url)); return new Response('ok'); }
    );
    assert.equal(insecure.status, 200);
    assert.equal((await insecure.json()).reason, 'slack_not_configured');
    assert.equal(calls.length, 0);
  } finally {
    console.warn = orig;
  }
});

test('the Training Zone endpoint posts the 90 Day message and ignores a bad token', async () => {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url: String(url), body: options.body, key: options.headers && options.headers['x-kit-api-key'] });
    return new Response('ok', { status: 200 });
  };
  const denied = await handleTzLead(request('POST', 'nope', { subscriber: person() }, '9699907'), env(), fetchImpl);
  assert.equal(denied.status, 401);
  assert.equal(calls.length, 0);
  const get = await onRequest({ request: request('GET', TOKEN, null, '9699907'), env: env() });
  assert.equal(get.status, 405);

  const posted = await handleTzLead(request('POST', TOKEN, {
    subscriber: person({
      phone_number: '8015550100',
      athlete_s_grade: '10th',
      best_time_to_call: 'After 5pm'
    })
  }, '9699907'), env(), fetchImpl);
  assert.equal(posted.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, SLACK);
  assert.equal(calls[0].url.includes('tym-secret'), false);
  assert.equal(calls[0].key, undefined);
  assert.equal(JSON.parse(calls[0].body).text, [
    ':clipboard: New Lead - 90 Day Shot Program',
    'Name: Jordan',
    'Email: jordan@example.com',
    'Phone: (801) 555-0100',
    "Athlete's Grade: 10th",
    'Best Time to Call: After 5pm',
    'Form: 90 Day Shot Program'
  ].join('\n'));
});
