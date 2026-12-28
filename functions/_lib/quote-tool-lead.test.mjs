import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const page = fs.readFileSync(new URL('../../quote-tool/index.html', import.meta.url), 'utf8');
const helperStart = page.indexOf('  const EMAIL_RE');
const helperEnd = page.indexOf('  function bindEmailHint');
assert.ok(helperStart > 0 && helperEnd > helperStart);
const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(page.slice(helperStart, helperEnd) + '\nthis.emailOk = emailOk; this.suggestEmail = suggestEmail; this.cleanPhone = cleanPhone;', sandbox);

test('quote tool email gate keeps Kit, analytics, and an optional phone field', () => {
  assert.match(page, /KIT_FORM_ID = '10094626'/);
  assert.match(page, /G-C44FWQVXVS/);
  assert.match(page, /posthog\.init\(/);
  assert.match(page, /fbq\('track', 'PageView'\)/);
  assert.match(page, /id="lphone"[^>]*type="tel"|type="tel" id="lphone"/);
  assert.match(page, /id="lphone"[^>]*autocomplete="tel"/);
  assert.match(page, /id="lphone"[^>]*inputmode="tel"/);
  assert.match(page, /placeholder="Phone \(optional\)"/);
  assert.doesNotMatch(page, /id="lphone"[^>]*required/);
  assert.doesNotMatch(page, /id="cphone"[^>]*required/);
  assert.match(page, /id="cphone"/);
  assert.match(page, /Did you mean /);
  assert.match(page, /fields\[' \+ n \+ '\]/);
  assert.match(page, /if \(n === 'phone' && !k\[n\]\) return/);
  assert.match(page, /input\[type=text\],input\[type=email\],input\[type=tel\]\{[^}]*font-size:16px/);
});

test('common email domain typos suggest a correction and valid addresses stay valid', () => {
  assert.equal(sandbox.emailOk('ada@gmail.com'), true);
  assert.equal(sandbox.emailOk('ada@company.co'), true);
  assert.equal(sandbox.emailOk('not-an-email'), false);
  assert.equal(sandbox.suggestEmail('ada@gmail.com'), '');
  assert.equal(sandbox.suggestEmail('ada@company.co'), '');
  for (const [typed, fixed] of [
    ['ada@gmial.com', 'ada@gmail.com'],
    ['ada@gmai.com', 'ada@gmail.com'],
    ['ada@gmail.co', 'ada@gmail.com'],
    ['ada@gmail.con', 'ada@gmail.com'],
    ['ada@hotmial.com', 'ada@hotmail.com'],
    ['ada@hotmal.com', 'ada@hotmail.com'],
    ['ada@yaho.com', 'ada@yahoo.com'],
    ['ada@yahooo.com', 'ada@yahoo.com'],
    ['ada@outlok.com', 'ada@outlook.com'],
    ['ada@iclod.com', 'ada@icloud.com']
  ]) {
    assert.equal(sandbox.suggestEmail(typed), fixed, typed);
    assert.equal(sandbox.emailOk(typed), true, typed);
  }
});

test('empty phone stays empty and does not become a required value', () => {
  assert.equal(sandbox.cleanPhone(''), '');
  assert.equal(sandbox.cleanPhone('   '), '');
  assert.equal(sandbox.cleanPhone(' (801) 555-0100 '), '(801) 555-0100');
});
