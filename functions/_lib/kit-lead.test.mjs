import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { onRequest } from '../api/kit-lead-webhook.js';
import {
  KIT_FORM_IDS,
  budgetDisplay,
  formatKitLead,
  handleKitLead,
  tokensMatch
} from './kit-lead.js';

const TOKEN = 'test-token';
const SLACK = 'https://hooks.slack.test/services/T/B/secret-path';
const MID = '$10\u201325k';
const DETAIL_25 = '$25\u201350k';

function env(extra = {}) {
  return { KIT_WEBHOOK_TOKEN: TOKEN, SLACK_LEADS_WEBHOOK_URL: SLACK, KIT_API_KEY: 'kit_key', ...extra };
}

function payload(extra = {}) {
  return {
    subscriber: {
      id: 42,
      first_name: 'Ada Lovelace',
      email_address: 'ada@example.com',
      fields: {
        phone: '8015550100',
        budget: 'under-10k',
        source: 'Theater Warm-Up',
        stage: 'Just researching',
        ...extra
      }
    }
  };
}

function request(method, token, body, form = 'theater') {
  const query = new URLSearchParams();
  if (token != null) query.set('token', token);
  if (form != null) query.set('form', form);
  return new Request('https://tymhomes.com/api/kit-lead-webhook?' + query.toString(), {
    method,
    headers: { 'content-type': 'application/json' },
    body: body == null ? undefined : JSON.stringify(body)
  });
}

function capture() {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({
      url: String(url),
      body: options.body,
      key: options.headers && options.headers['x-kit-api-key']
    });
    if (String(url).startsWith('https://api.kit.com/')) {
      return new Response(JSON.stringify({
        subscriber: {
          id: 42,
          first_name: 'Ada Lovelace',
          email_address: 'ada@example.com',
          fields: {
            phone: '8015550100',
            budget: '10-25k',
            source: 'Theater Warm-Up',
            stage: 'Actively planning'
          }
        }
      }), { status: 200 });
    }
    return new Response('ok', { status: 200 });
  };
  return { calls, fetchImpl };
}

function memoryKv() {
  const store = new Map();
  return {
    store,
    async get(key) { return store.has(key) ? store.get(key).value : null; },
    async put(key, value, opts) { store.set(key, { value, opts }); }
  };
}

function theaterText(tier, budget, interest, stage) {
  return [
    '*New theater lead · ' + tier + '*',
    '*Ada Lovelace*',
    'ada@example.com · (801) 555-0100',
    'Budget: ' + budget + ' · Interest: ' + interest + ' · Stage: ' + stage,
    'Source: https://tymhomes.com/theater-quote/ · <https://app.kit.com/subscribers/42|Kit subscriber>'
  ].join('\n');
}

test('token compare is exact and rejects an empty secret', async () => {
  assert.equal(await tokensMatch(TOKEN, TOKEN), true);
  assert.equal(await tokensMatch('a', TOKEN), false);
  assert.equal(await tokensMatch(TOKEN + '-longer', TOKEN), false);
  assert.equal(await tokensMatch('', TOKEN), false);
  assert.equal(await tokensMatch(TOKEN, ''), false);
  assert.equal(await tokensMatch('', ''), false);
});

test('a missing or wrong token is 401 and Slack is never called', async () => {
  const { calls, fetchImpl } = capture();
  const boom = async () => { throw new Error('should not send'); };
  const missing = await handleKitLead(request('POST', null, payload(), 'theater'), env(), boom);
  const wrong = await handleKitLead(request('POST', 'nope', payload(), 'theater'), env(), boom);
  const unset = await handleKitLead(request('POST', TOKEN, payload(), 'theater'), { SLACK_LEADS_WEBHOOK_URL: SLACK }, boom);
  assert.equal(missing.status, 401);
  assert.equal(wrong.status, 401);
  assert.equal(unset.status, 401);
  for (const res of [missing, wrong, unset]) {
    const body = await res.json();
    assert.equal(body.error, 'unauthorized');
    assert.equal(JSON.stringify(body).includes(TOKEN), false);
    assert.equal(JSON.stringify(body).includes('nope'), false);
  }
  assert.equal(calls.length, 0);

  const get = await onRequest({ request: request('GET', TOKEN, null, 'theater'), env: env() });
  assert.equal(get.status, 405);
});

test('theater formatting uses each budget tier', () => {
  assert.deepEqual(budgetDisplay('under-10k'), { tier: 'Under $10k', detail: 'Under $10k' });
  assert.deepEqual(budgetDisplay('10-25k'), { tier: MID, detail: MID });
  assert.deepEqual(budgetDisplay(MID), { tier: MID, detail: MID });
  assert.deepEqual(budgetDisplay('25-50k'), { tier: '$25k+', detail: DETAIL_25 });
  assert.deepEqual(budgetDisplay('50k-plus'), { tier: '$25k+', detail: '$50k+' });

  const under = formatKitLead({ form: '9802203', subscriber: payload().subscriber });
  assert.equal(under.text, theaterText('Under $10k', 'Under $10k', 'Theater Warm-Up', 'Just researching'));
  assert.equal(under.text.includes('NEW $10k THEATER'), false);

  const mid = formatKitLead({
    form: 'theater',
    subscriber: payload({ budget: '10-25k', stage: 'planning', source: 'Theater Warm-Up' }).subscriber
  });
  assert.equal(mid.text, theaterText(MID, MID, 'Theater Warm-Up', 'Actively planning'));
  assert.equal(mid.text.includes('Under $10k'), false);

  const top = formatKitLead({
    form: '9802203',
    subscriber: payload({ budget: '25-50k', source: 'Theater Qualified', stage: 'Actively planning' }).subscriber
  });
  assert.equal(top.text, theaterText('$25k+', DETAIL_25, 'Theater Qualified', 'Actively planning'));
  assert.equal(top.text.includes('Under $10k'), false);
  assert.equal(top.text.includes('NEW $10k'), false);

  const plus = formatKitLead({
    form: 'theater-qualified',
    subscriber: payload({ budget: '50k-plus', source: 'Theater Qualified', stage: 'Ready to buy' }).subscriber
  });
  assert.equal(plus.text, theaterText('$25k+', '$50k+', 'Theater Qualified', 'Ready to buy'));
  assert.equal(plus.text.includes('$25k+'), true);
  assert.equal(plus.text.includes('Under $10k'), false);
});

test('a lead name cannot ping the channel', () => {
  const text = formatKitLead({
    form: 'theater',
    subscriber: {
      id: 42,
      first_name: '<!channel> <http://x|y>',
      email_address: 'ada@example.com',
      fields: { budget: 'under-10k', phone: '8015550100', source: 'Theater Warm-Up' }
    }
  }).text;
  assert.equal(text.includes('<!channel>'), false);
  assert.equal(text.includes('<http://x'), false);
  assert.equal(text.includes('&lt;!channel&gt;'), true);
  assert.equal(text.includes('&lt;http://x|y&gt;'), true);
  assert.match(text, /<https:\/\/app\.kit\.com\/subscribers\/42\|Kit subscriber>/);
});

test('quote tool signups get their own header', () => {
  const text = formatKitLead({
    form: '10094626',
    subscriber: {
      id: 77,
      first_name: 'Sam Rivera',
      email_address: 'sam@example.com',
      fields: {
        estimate: '$18,400',
        package: 'Sonos, Lutron Caseta, Alexa',
        source: 'yourtech'
      }
    }
  }).text;
  assert.equal(text, [
    '*New Quote Tool lead*',
    '*Sam Rivera*',
    'sam@example.com',
    'Estimate: $18,400 · Package: Sonos, Lutron Caseta, Alexa',
    'Source: https://tymhomes.com/quote-tool/ · <https://app.kit.com/subscribers/77|Kit subscriber>'
  ].join('\n'));
  assert.equal(/theater/i.test(text), false);
  assert.equal(text.includes('$10k'), false);

  const withPhone = formatKitLead({
    form: '10094626',
    subscriber: {
      id: 77,
      first_name: 'Sam Rivera',
      email_address: 'sam@example.com',
      fields: {
        estimate: '$18,400',
        package: 'Sonos, Lutron Caseta, Alexa',
        phone: '8015550100',
        source: 'yourtech'
      }
    }
  }).text;
  assert.match(withPhone, /sam@example.com · \(801\) 555-0100/);
});

test('landscape speaker leads keep the warm-up form and get their own Slack label', () => {
  const formatted = formatKitLead({
    form: '9802227',
    subscriber: payload({
      source: 'Utah landscape speakers',
      zip: 'Draper',
      quote_details: 'Wired: Yes · Yard finished: Yes · Speakers: Need help picking'
    }).subscriber
  });
  assert.equal(formatted.profile.kind, 'landscape');
  assert.match(formatted.text, /^\*New Utah landscape speakers lead\*/);
  assert.equal(formatted.text.includes('New theater lead'), false);
  assert.match(formatted.text, /Interest: Utah landscape speakers/);
  assert.match(formatted.text, /City: Draper/);
  assert.match(formatted.text, /Source: https:\/\/tymhomes.com\/utah\/landscape-speakers\//);
});

test('the shared warm-up form does not call a quote request a theater lead', () => {
  const text = formatKitLead({
    form: '9802227',
    subscriber: payload({ budget: 'under-10k', source: 'Quote Request', quote_details: 'Media room, already framed' }).subscriber
  }).text;
  assert.match(text, /^\*New quote request\*/);
  assert.equal(text.includes('New theater lead'), false);
  assert.match(text, /Source: https:\/\/tymhomes.com\/not-a-fit\//);
  assert.match(text, /Notes: Media room, already framed/);
});

test('Utah home theater signups on the warm-up form keep their own Slack source', () => {
  const text = formatKitLead({
    form: '9802227',
    subscriber: payload({
      budget: '',
      source: 'Utah Home Theater Installation',
      zip: 'Draper',
      quote_details: 'Utah home theater installation | City/ZIP: Draper | Wired: Yes'
    }).subscriber
  }).text;
  assert.match(text, /^\*New Utah home theater lead\*/);
  assert.equal(text.includes('New theater lead'), false);
  assert.equal(text.includes('New quote request'), false);
  assert.match(text, /Source: https:\/\/tymhomes.com\/utah\/home-theater-installation\//);
  assert.match(text, /City: Draper/);
  assert.match(text, /Wired: Yes/);
});

test('a subscriber with no form is not labeled a theater lead', () => {
  const text = formatKitLead({
    subscriber: { id: 9, first_name: 'Ash', email_address: 'ash@example.com', fields: {} }
  }).text;
  assert.match(text, /^\*New Kit form lead\*/);
  assert.equal(/theater/i.test(text), false);
});

test('an estimate form id on the theater URL is not posted', async () => {
  const { calls, fetchImpl } = capture();
  const body = {
    events: [{
      id: 'evt-estimate',
      type: 'subscriber.subscribed_to_form',
      data: {
        subscriber: { id: 77, first_name: 'Sam', email_address: 'sam@example.com', fields: { estimate: '$18,400' } },
        form: { id: 10094626, name: 'YourTech' }
      }
    }]
  };
  const res = await handleKitLead(request('POST', TOKEN, body, 'theater'), env(), fetchImpl);
  assert.equal(res.status, 200);
  assert.equal(calls.length, 0);
  const parsed = await res.json();
  assert.equal(parsed.posted, 0);
});

test('a new-subscriber event is ignored', async () => {
  const { calls, fetchImpl } = capture();
  const body = {
    events: [{
      id: 'evt-created',
      type: 'subscriber.created',
      data: { subscriber: { id: 5, first_name: 'Buyer', email_address: 'buyer@example.com' } }
    }]
  };
  const res = await handleKitLead(request('POST', TOKEN, body, 'theater'), env(), fetchImpl);
  assert.equal(res.status, 200);
  assert.equal(calls.length, 0);
});

test('missing Quo and Slack destinations return 200 and warn, without throwing', async () => {
  const warns = [];
  const orig = console.warn;
  console.warn = (msg) => warns.push(String(msg));
  const calls = [];
  try {
    const res = await handleKitLead(request('POST', TOKEN, payload(), '9802203'), { KIT_WEBHOOK_TOKEN: TOKEN }, async (url) => {
      calls.push(String(url));
      return new Response('ok');
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.posted, 0);
    assert.equal(body.reason, 'destination_not_configured');
    assert.equal(calls.length, 0);
    assert.match(warns.join('\n'), /No Quo or Slack destination configured/);
    assert.equal(warns.join('\n').includes(TOKEN), false);

    warns.length = 0;
    const insecure = await handleKitLead(
      request('POST', TOKEN, payload(), 'theater'),
      { KIT_WEBHOOK_TOKEN: TOKEN, SLACK_LEADS_WEBHOOK_URL: 'http://hooks.slack.test/services/T/B/secret-path' },
      async (url) => { calls.push(String(url)); return new Response('ok'); }
    );
    assert.equal(insecure.status, 200);
    assert.equal(calls.length, 0);
    assert.match(warns.join('\n'), /No Quo or Slack destination configured/);
    assert.equal(warns.join('\n').includes('secret-path'), false);
  } finally {
    console.warn = orig;
  }
});

test('the handler posts the theater message and loads fields the payload left out', async () => {
  const { calls, fetchImpl } = capture();
  const posted = await handleKitLead(request('POST', TOKEN, payload({ budget: '25-50k', source: 'Theater Qualified', stage: 'Actively planning' }), '9802203'), env(), fetchImpl);
  assert.equal(posted.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, SLACK);
  assert.equal(JSON.parse(calls[0].body).text, theaterText('$25k+', DETAIL_25, 'Theater Qualified', 'Actively planning'));
  assert.equal(calls[0].body.includes('secret-path'), false);

  const bare = await handleKitLead(request('POST', TOKEN, {
    subscriber: { id: 42, first_name: 'Ada Lovelace', email_address: 'ada@example.com' }
  }, 'theater'), env(), fetchImpl);
  assert.equal(bare.status, 200);
  const kitCall = calls.find(call => call.url.startsWith('https://api.kit.com/v4/subscribers/42'));
  assert.ok(kitCall);
  assert.equal(kitCall.key, 'kit_key');
  const second = JSON.parse(calls.filter(call => call.url === SLACK)[1].body).text;
  assert.match(second, new RegExp('\\*New theater lead · ' + MID.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\*'));
  assert.match(second, /\(801\) 555-0100/);
});

test('a KV binding skips a retry and a failed post stays retryable', async () => {
  const kv = memoryKv();
  const { calls, fetchImpl } = capture();
  const first = await handleKitLead(request('POST', TOKEN, payload(), '9802203'), env({ KIT_LEADS: kv }), fetchImpl);
  const second = await handleKitLead(request('POST', TOKEN, payload(), '9802203'), env({ KIT_LEADS: kv }), fetchImpl);
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.equal(calls.length, 1);
  assert.equal((await second.json()).duplicate, true);
  const saved = [...kv.store.values()][0];
  assert.equal(saved.value, '1');
  assert.equal(saved.opts.expirationTtl, 15 * 60);

  const other = memoryKv();
  other.list = async () => ({ keys: [] });
  other.delete = async () => {};
  const viaOther = capture();
  const named = await handleKitLead(request('POST', TOKEN, payload(), '9802203'), env({ SOME_KV: other }), viaOther.fetchImpl);
  const again = await handleKitLead(request('POST', TOKEN, payload(), '9802203'), env({ SOME_KV: other }), viaOther.fetchImpl);
  assert.equal(named.status, 200);
  assert.equal(again.status, 200);
  assert.equal(viaOther.calls.length, 1);

  const failing = memoryKv();
  const warns = [];
  const orig = console.warn;
  console.warn = (msg) => warns.push(String(msg));
  let slackCalls = 0;
  try {
    const failFetch = async (url) => {
      if (String(url) === SLACK) slackCalls += 1;
      return new Response('no', { status: 500 });
    };
    const failed = await handleKitLead(request('POST', TOKEN, payload(), '9802203'), env({ KIT_LEADS: failing }), failFetch);
    assert.equal(failed.status, 502);
    assert.equal(failing.store.size, 0);
    assert.equal(slackCalls, 1);
    assert.match(warns.join('\n'), /Kit lead Slack post failed/);
    assert.equal(warns.join('\n').includes('secret-path'), false);
    assert.equal(warns.join('\n').includes('kit_key'), false);
  } finally {
    console.warn = orig;
  }
});

test('form ids match the pages that post to Kit', () => {
  const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
  const theater = read('../../theater-quote/index.html');
  const quote = read('../../quote-tool/index.html');
  const guides = read('../../guides/index.html');
  const bundle = read('../../free-bundle/index.html');
  const order = read('../../packages/aetherion-max/index.html');
  const notAFit = read('../../not-a-fit/index.html');
  const landscape = read('../../utah/landscape-speakers/index.html');
  assert.match(theater, /KIT_FORM_QUALIFIED = '9802203'/);
  assert.match(theater, /KIT_FORM_WARMUP\s+= '9802227'/);
  assert.match(landscape, /LEAD_URL = '\/api\/site-lead'/);
  assert.match(landscape, /Utah landscape speakers/);
  assert.match(quote, /KIT_FORM_ID = '10094626'/);
  assert.equal(guides.includes('KIT_FORM_ID'), false);
  assert.equal(guides.includes('10294616'), false);
  assert.equal(guides.includes('guides-form'), false);
  assert.match(bundle, /app\.kit\.com\/forms\/9445280\/subscriptions/);
  assert.match(order, /KIT_FORM_ORDER = '9860945'/);
  assert.match(notAFit, /KIT_FORM_WARMUP = '9802227'/);
  assert.equal(KIT_FORM_IDS['9802203'].kind, 'theater');
  assert.equal(KIT_FORM_IDS['9802203'].page, 'https://tymhomes.com/theater-quote/');
  assert.equal(KIT_FORM_IDS['10094626'].kind, 'estimate');
  assert.equal(KIT_FORM_IDS['10094626'].header, 'New Quote Tool lead');
  assert.equal(KIT_FORM_IDS['9445280'].kind, 'download');
  assert.equal(KIT_FORM_IDS['10294616'].kind, 'download');
  assert.equal(KIT_FORM_IDS['9860945'].kind, 'package');
  assert.equal(KIT_FORM_IDS['9802227'].kind, 'theater');
});

const QUO = 'https://quo.example/automations/webhook/followup';
function captureAll() {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url: String(url), body: options.body, headers: options.headers || {} });
    if (String(url).startsWith('https://api.kit.com/')) return new Response(JSON.stringify({ subscriber: null }), { status: 404 });
    return new Response('ok', { status: 200 });
  };
  return { calls, fetchImpl };
}

test('Quo settings send follow-up leads to the Quo webhook with a Bearer key', async () => {
  const { calls, fetchImpl } = captureAll();
  const res = await handleKitLead(
    request('POST', TOKEN, payload({ budget: '10-25k' }), '9802203'),
    env({ QUO_FOLLOWUP_WEBHOOK_URL: QUO, QUO_FOLLOWUP_WEBHOOK_SECRET: 'quo-key' }),
    fetchImpl
  );
  assert.equal(res.status, 200);
  assert.equal((await res.json()).posted, 1);
  const posts = calls.filter(c => !c.url.startsWith('https://api.kit.com/'));
  assert.equal(posts.length, 1);
  assert.equal(posts[0].url, QUO);
  assert.equal(posts[0].headers.authorization, 'Bearer quo-key');
  const body = JSON.parse(posts[0].body);
  assert.equal(body.type, 'follow_up_lead');
  assert.equal(body.email, 'ada@example.com');
  assert.equal(body.name, 'Ada Lovelace');
  assert.equal(body.text.includes('*'), false);
  assert.match(body.text, /New theater lead/);
  assert.equal(calls.some(c => c.url === SLACK), false);
});

test('without Quo settings the lead still goes to Slack', async () => {
  const { calls, fetchImpl } = captureAll();
  const res = await handleKitLead(request('POST', TOKEN, payload(), '9802227'), env(), fetchImpl);
  assert.equal((await res.json()).posted, 1);
  const posts = calls.filter(c => !c.url.startsWith('https://api.kit.com/'));
  assert.equal(posts[0].url, SLACK);
  assert.equal(posts[0].headers.authorization, undefined);
});

test('Quo URL without its secret falls back to Slack', async () => {
  const { calls, fetchImpl } = captureAll();
  const res = await handleKitLead(
    request('POST', TOKEN, payload(), '9802203'),
    env({ QUO_FOLLOWUP_WEBHOOK_URL: QUO }),
    fetchImpl
  );
  assert.equal((await res.json()).posted, 1);
  const posts = calls.filter(c => !c.url.startsWith('https://api.kit.com/'));
  assert.equal(posts[0].url, SLACK);
  assert.equal(posts[0].headers.authorization, undefined);
});

test('Quo follow-up webhook works without a Slack URL', async () => {
  const { calls, fetchImpl } = captureAll();
  const res = await handleKitLead(
    request('POST', TOKEN, payload(), '9802203'),
    { KIT_WEBHOOK_TOKEN: TOKEN, KIT_API_KEY: 'kit_key', QUO_FOLLOWUP_WEBHOOK_URL: QUO, QUO_FOLLOWUP_WEBHOOK_SECRET: 'quo-key' },
    fetchImpl
  );
  assert.equal((await res.json()).posted, 1);
  const posts = calls.filter(c => !c.url.startsWith('https://api.kit.com/'));
  assert.equal(posts[0].url, QUO);
  assert.equal(posts[0].headers.authorization, 'Bearer quo-key');
});

test('free download signups (9445280 and 10294616) never send an alert', async () => {
  for (const form of ['9445280', '10294616']) {
    for (const extra of [{}, { QUO_FOLLOWUP_WEBHOOK_URL: QUO, QUO_FOLLOWUP_WEBHOOK_SECRET: 'quo-key' }]) {
      const { calls, fetchImpl } = captureAll();
      const res = await handleKitLead(
        request('POST', TOKEN, payload(), form),
        env(extra),
        fetchImpl
      );
      assert.equal(res.status, 200, form);
      assert.equal((await res.json()).posted, 0, form);
      assert.equal(calls.filter(c => !c.url.startsWith('https://api.kit.com/')).length, 0, form);
    }
  }
});

test('a quote tool webhook without phone loads the subscriber so Slack can show it', async () => {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url: String(url), body: options.body });
    if (String(url).startsWith('https://api.kit.com/')) {
      return new Response(JSON.stringify({
        subscriber: {
          id: 77,
          first_name: 'Sam Rivera',
          email_address: 'sam@example.com',
          fields: { estimate: '$18,400', package: 'Sonos, Lutron Caseta, Alexa', phone: '8015550100', source: 'yourtech' }
        }
      }), { status: 200 });
    }
    return new Response('ok', { status: 200 });
  };
  const res = await handleKitLead(request('POST', TOKEN, {
    subscriber: {
      id: 77,
      first_name: 'Sam Rivera',
      email_address: 'sam@example.com',
      fields: { estimate: '$18,400', package: 'Sonos, Lutron Caseta, Alexa', source: 'yourtech' }
    }
  }, '10094626'), env(), fetchImpl);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).posted, 1);
  assert.ok(calls.find(call => call.url.startsWith('https://api.kit.com/v4/subscribers/77')));
  assert.match(JSON.parse(calls.find(call => call.url === SLACK).body).text, /\(801\) 555-0100/);
});

test('Quote Tool and package order leads are sent', async () => {
  for (const form of ['10094626', '9860945']) {
    const { calls, fetchImpl } = captureAll();
    const res = await handleKitLead(
      request('POST', TOKEN, payload(), form),
      env({ QUO_FOLLOWUP_WEBHOOK_URL: QUO, QUO_FOLLOWUP_WEBHOOK_SECRET: 'quo-key' }),
      fetchImpl
    );
    assert.equal((await res.json()).posted, 1, form);
    assert.equal(calls.filter(c => c.url === QUO).length, 1, form);
  }
});
