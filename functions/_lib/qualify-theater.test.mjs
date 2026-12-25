import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const page = fs.readFileSync(new URL('../../theater-quote/index.html', import.meta.url), 'utf8');
const script = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)]
  .map((match) => match[1])
  .find((source) => source.includes('KIT_FORM_QUALIFIED'));

const sandbox = {
  window: {},
  URLSearchParams,
  encodeURIComponent,
  document: {
    getElementById() {
      return { addEventListener() {} };
    }
  }
};
sandbox.globalThis = sandbox;
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(script, sandbox);
const qualify = sandbox.TymTheaterQualify;

const sample = {
  firstName: 'Ada',
  email: 'ada@example.com',
  phone: '(801) 555-0100'
};

function submission(overrides) {
  const result = qualify.buildSubmission({ ...sample, ready: 'yes', budget: '25-50k', stage: 'planning', ...overrides });
  return { ...result, fields: Object.fromEntries(new URLSearchParams(result.body)) };
}

test('budget options and phone field are on the qualifier', () => {
  assert.match(page, /What's your budget for theater equipment\?/);
  for (const [value, label] of [
    ['under-10k', 'Under $10k'],
    ['10-25k', '$10–25k'],
    ['25-50k', '$25–50k'],
    ['50k-plus', '$50k+']
  ]) {
    assert.match(page, new RegExp('name="q2" value="' + value + '"'));
    assert.match(page, new RegExp('>' + label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '<'));
  }
  assert.doesNotMatch(page, /Under \$25,000/);
  assert.match(page, /type="tel" name="phone"[^>]*inputmode="tel"/);
  assert.match(page, /input\[type="email"\],\s*input\[type="tel"\],\s*input\[type="text"\]\s*\{[^}]*font-size:\s*16px/);
  assert.match(page, /<title>Design My Theater — Quick Quote \| Tym<\/title>/);
  assert.equal(page.includes('/qualify-theater'), false);
  assert.equal(page.includes('href="/qualify/"'), false);
  assert.match(page, /calendly\.com\/smartdesigns\/design-service-call/);
  assert.match(page, /name="robots" content="noindex, follow"/);
  assert.doesNotMatch(page, /quick-call-project-review/);
});

test('$25k+ with a near-term planning or ready project qualifies for the free call', () => {
  for (const budget of ['25-50k', '50k-plus']) {
    for (const stage of ['planning', 'ready']) {
      const result = submission({ budget, stage });
      assert.equal(result.qualified, true);
      assert.equal(result.kitFormId, '9802203');
      assert.equal(result.fields['fields[budget]'], budget);
      assert.equal(result.fields['fields[source]'], 'Theater Qualified');
      assert.equal(new URL(result.redirectUrl).pathname, '/smartdesigns/design-service-call');
      assert.equal(result.redirectUrl.includes('quick-call'), false);
    }
  }
});

test('under $25k, not ready, or still researching goes to the warm-up form', () => {
  const cases = [
    { budget: 'under-10k', ready: 'yes', stage: 'ready' },
    { budget: '10-25k', ready: 'yes', stage: 'planning' },
    { budget: '50k-plus', ready: 'no', stage: 'ready' },
    { budget: '25-50k', ready: 'yes', stage: 'researching' },
    { budget: 'under-10k', ready: 'no', stage: 'researching' }
  ];
  for (const answers of cases) {
    const result = submission(answers);
    assert.equal(result.qualified, false, JSON.stringify(answers));
    assert.equal(result.kitFormId, '9802227');
    assert.equal(result.fields['fields[budget]'], answers.budget);
    assert.equal(result.fields['fields[source]'], 'Theater Warm-Up');
    const redirect = new URL(result.redirectUrl, 'https://tymhomes.com');
    assert.equal(redirect.pathname, '/not-a-fit/');
    assert.equal(redirect.searchParams.get('budget'), answers.budget);
    assert.equal(redirect.searchParams.get('name'), 'Ada');
    assert.equal(redirect.searchParams.get('email'), 'ada@example.com');
  }
});

test('Kit payload sends phone on the same field key the Aetherion form uses', () => {
  const result = submission({ budget: '50k-plus', stage: 'ready' });
  assert.equal(result.fields.email_address, 'ada@example.com');
  assert.equal(result.fields['fields[first_name]'], 'Ada');
  assert.equal(result.fields['fields[phone]'], '(801) 555-0100');
  assert.equal(result.fields['fields[budget]'], '50k-plus');
  assert.equal(result.fields['fields[stage]'], 'Ready to buy');
  assert.equal(result.fields['fields[source]'], 'Theater Qualified');
  assert.deepEqual(Object.keys(result.fields), [
    'email_address',
    'fields[first_name]',
    'fields[phone]',
    'fields[budget]',
    'fields[stage]',
    'fields[source]'
  ]);

  const aetherion = fs.readFileSync(new URL('../../packages/aetherion-max/index.html', import.meta.url), 'utf8');
  assert.match(aetherion, /const KIT_FORM_ORDER = '9860945'/);
  assert.match(aetherion, /'fields\[phone\]':\s+phone/);

  const notAFit = fs.readFileSync(new URL('../../not-a-fit/index.html', import.meta.url), 'utf8');
  assert.match(notAFit, /const KIT_FORM_WARMUP = '9802227'/);
  assert.match(notAFit, /'fields\[budget\]':\s+budget/);
  assert.match(notAFit, /'fields\[quote_details\]':\s+details/);
  assert.doesNotMatch(notAFit, /type="tel"/);
});

test('phone validation accepts a formatted number and rejects a short one', () => {
  assert.equal(qualify.isPlausiblePhone('(801) 555-0100'), true);
  assert.equal(qualify.isPlausiblePhone('+1 801 555 0100'), true);
  assert.equal(qualify.isPlausiblePhone('555-0100'), false);
  assert.equal(qualify.isPlausiblePhone('call me'), false);
  assert.equal(qualify.isPlausiblePhone(''), false);
});
