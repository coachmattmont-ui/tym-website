import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const page = fs.readFileSync(new URL('../../utah/landscape-speakers/index.html', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../../assets/utah-landscape.css', import.meta.url), 'utf8');
const sitemap = fs.readFileSync(new URL('../../sitemap.xml', import.meta.url), 'utf8');
const script = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)]
  .map((match) => match[1])
  .find((source) => source.includes('TymLandscapeLead'));

const sandbox = {
  window: {},
  URLSearchParams,
  document: {
    getElementById() { return null; }
  }
};
sandbox.globalThis = sandbox;
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(script, sandbox);
const lead = sandbox.TymLandscapeLead;

test('landscape speakers page is indexable static HTML with the approved copy and schema', () => {
  assert.match(page, /<title>Landscape &amp; Outdoor Speaker Installation in Utah \| One Day<\/title>/);
  assert.match(page, /rel="canonical" href="https:\/\/tymhomes\.com\/utah\/landscape-speakers\/"/);
  assert.match(page, /name="robots" content="index, follow"/);
  assert.equal(page.includes('noindex'), false);
  assert.match(page, /Landscape &amp; Outdoor Speaker Installation in Utah/);
  assert.equal(page.includes('prewire select'), false);
  assert.equal(page.includes('Where we install outdoor speakers across Utah homes'), false);
  assert.match(page, /bocaraton\.webp/);
  assert.match(page, /hero-house-dusk\.webp/);
  assert.match(page, /utah-landscape-firepit-speaker\.webp/);
  assert.match(page, /Utah backyard fire pit with a landscape speaker/);
  assert.match(page, /Recent Utah outdoor audio projects\./);
  assert.match(css, /\.mk \.utah-strip img\{width:100%;height:auto;aspect-ratio:4\/3/);
  assert.match(page, /utah-landscape-pool-sunset\.webp/);
  assert.match(page, /utah-landscape-sport-court\.webp/);
  assert.match(page, /utah-landscape-putting-green\.webp/);
  assert.match(page, /"name": "Landscape & Outdoor Speaker Installation in Utah"/);
  assert.match(page, /"@type": "FAQPage"/);
  assert.match(page, /G-C44FWQVXVS/);
  assert.match(page, /phc_w45yKU5rbde8jBYEEWEVSGPVE7FvDPGHprpaikmesaAr/);
  assert.match(page, /522485526738484/);
  assert.match(page, /\/assets\/home-apple\.css\?v=/);
  assert.match(page, /\/assets\/utah-landscape-home\.css\?v=/);
  assert.match(page, /\/assets\/utah-landscape\.css\?v=/);
  assert.match(page, /href="\/theater\/">Theaters</);
  assert.match(page, /href="\/utah\/home-theater-installation\/">Utah Home Theater Install</);
  assert.match(page, /href="\/utah\/landscape-speakers\/">Utah Landscape Speakers</);
  assert.match(page, /aria-label="Breadcrumb"/);
  assert.match(page, /<a href="\/utah\/">Utah<\/a>/);
  assert.match(page, /"name": "Utah"/);
  assert.match(page, /"item": "https:\/\/tymhomes.com\/utah\/"/);
  assert.equal(page.includes('class="soon"'), false);
  assert.equal(/Google rating|\d\.\d\s*(?:\/\s*5|stars?|out of 5)/i.test(page), false);
  assert.equal(page.includes('4.1'), false);
  assert.match(sitemap, /https:\/\/tymhomes\.com\/utah\/landscape-speakers\//);
});

test('yard form posts to the theater-quote Kit path with a landscape source and phone', () => {
  assert.match(page, /id="l-phone"[^>]*type="tel"/);
  assert.match(page, /KIT_FORM_ID = '9802227'/);
  assert.match(page, /https:\/\/app\.kit\.com\/forms\/' \+ KIT_FORM_ID \+ '\/subscriptions/);
  assert.equal(page.includes('action="#"'), false);
  assert.equal(page.includes('onsubmit="return false"'), false);
  assert.equal(lead.kitUrl, 'https://app.kit.com/forms/9802227/subscriptions');
  assert.equal(lead.isPlausiblePhone('(801) 555-0123'), true);
  assert.equal(lead.isPlausiblePhone('555'), false);
  const submission = lead.buildSubmission({
    name: 'Ada Lovelace',
    phone: '(801) 555-0123',
    email: 'ada@example.com',
    city: 'Draper',
    notes: 'Patio and lawn',
    photos: 'yard.jpg',
    wired: 'yes',
    ready: 'yes',
    gear: 'none',
    when: 'asap'
  });
  const fields = Object.fromEntries(new URLSearchParams(submission.body));
  assert.equal(fields.email_address, 'ada@example.com');
  assert.equal(fields['fields[first_name]'], 'Ada Lovelace');
  assert.equal(fields['fields[phone]'], '(801) 555-0123');
  assert.equal(fields['fields[source]'], 'Utah landscape speakers');
  assert.equal(fields['fields[zip]'], 'Draper');
  assert.match(fields['fields[quote_details]'], /Wired: Yes/);
  assert.match(fields['fields[quote_details]'], /Photos selected: yard\.jpg/);
});
