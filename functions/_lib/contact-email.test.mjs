import assert from 'node:assert/strict';
import test from 'node:test';
import { applyContactEmail, TYM_EMAIL } from './contact-email.js';

test('the contact address is the launch mailbox and HTML fills it from one token', () => {
  assert.equal(TYM_EMAIL, 'design@tymhomes.com');
  const html = '<a href="mailto:__TYM_EMAIL__">__TYM_EMAIL__</a> <a href="tel:+18017831958">(801) 783-1958</a>';
  const out = applyContactEmail(html);
  assert.equal(out, '<a href="mailto:design@tymhomes.com">design@tymhomes.com</a> <a href="tel:+18017831958">(801) 783-1958</a>');
  assert.equal(applyContactEmail('no token'), 'no token');
  assert.equal(out.includes('__TYM_EMAIL__'), false);
});
