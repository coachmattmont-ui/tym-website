import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const page = fs.readFileSync(new URL('../../utah/home-theater-installation/index.html', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../../assets/utah-theater-apple.css', import.meta.url), 'utf8');
const script = fs.readFileSync(new URL('../../assets/utah-theater.js', import.meta.url), 'utf8');
const sitemap = fs.readFileSync(new URL('../../sitemap.xml', import.meta.url), 'utf8');
const theater = fs.readFileSync(new URL('../../theater/index.html', import.meta.url), 'utf8');
const home = fs.readFileSync(new URL('../../index.html', import.meta.url), 'utf8');

const sandbox = { window: {}, URLSearchParams, document: { getElementById() { return null; } } };
sandbox.globalThis = sandbox;
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(script, sandbox);
const utah = sandbox.TymUtahTheater;

test('Utah home theater page is indexable static HTML with the approved copy and schema', () => {
  assert.match(page, /<title>Home Theater Installation in Utah &amp; Salt Lake City \| Tym<\/title>/);
  assert.match(page, /rel="canonical" href="https:\/\/tymhomes\.com\/utah\/home-theater-installation\/"/);
  assert.match(page, /name="robots" content="index, follow"/);
  assert.equal(page.includes('noindex'), false);
  assert.match(page, /Home Theater Installation in Utah: Already Wired\? Let’s Finish It\./);
  assert.equal(page.includes('prewire select'), false);
  assert.match(page, /utah-theater-starlight-bar\.webp/);
  assert.match(page, /Utah home theater with star ceiling, bar and theater seating installed by TYM/);
  assert.match(page, /Recent Utah theaters\./);
  assert.match(css, /\.utah-ht \.utah-strip img\{width:100%;height:auto;aspect-ratio:4\/3/);
  assert.match(page, /Midway Cinema/);
  assert.match(page, /Holladay Cinema/);
  assert.match(page, /Mine Shaft Theater/);
  assert.match(page, /Bronco/);
  assert.match(page, /Your home theater, installed in one day\./);
  assert.match(page, /"@type": "HomeAndConstructionBusiness"/);
  assert.match(page, /"@type": "FAQPage"/);
  assert.match(page, /How long does a home theater installation take\?/);
  assert.match(page, /G-C44FWQVXVS/);
  assert.match(page, /522485526738484/);
  assert.match(page, /phc_w45yKU5rbde8jBYEEWEVSGPVE7FvDPGHprpaikmesaAr/);
  assert.match(page, /\/assets\/home-apple\.css\?v=/);
  assert.match(page, /\/assets\/homepage-apple\.css\?v=/);
  assert.match(page, /\/assets\/utah-theater-apple\.css\?v=/);
  assert.equal(page.includes('mockup.css'), false);
  assert.equal(page.includes('local.css'), false);
  assert.equal(/aggregateRating/i.test(page), false);
  assert.equal(page.includes('4.1'), false);
  assert.equal(/Google rating/i.test(page), false);
  assert.match(page, /href="\/theater\/">Theaters</);
  assert.match(page, /href="\/utah\/home-theater-installation\/">Utah Home Theater Install</);
  assert.match(page, /aria-label="Breadcrumb"/);
  assert.match(page, /<a href="\/utah\/">Utah<\/a>/);
  assert.match(page, /"name": "Utah"/);
  assert.match(page, /"item": "https:\/\/tymhomes.com\/utah\/"/);
  assert.match(sitemap, /https:\/\/tymhomes\.com\/utah\/home-theater-installation\//);
  assert.match(theater, /href="\/utah\/home-theater-installation\/">Utah Home Theater Install</);
  assert.match(home, /href="\/utah\/home-theater-installation\/">Utah Home Theater Install</);
  assert.match(home, /href="\/utah\/landscape-speakers\/">Utah Landscape Speakers</);
  assert.equal(home.includes('class="soon"'), false);
});

test('the room form posts to the same-origin lead function', () => {
  assert.match(page, /id="utah-theater-form"/);
  assert.match(page, /name="phone"/);
  assert.match(page, /name="email"/);
  assert.match(page, /name="city"/);
  assert.match(page, /name="notes"/);
  assert.match(page, /name="website"/);
  assert.match(page, /Thanks\. We got your note\./);
  assert.equal(utah.leadUrl, '/api/site-lead');
  const submission = utah.buildSubmission({
    name: 'Ada Lovelace',
    email: 'ada@example.com',
    phone: '(801) 555-0100',
    city: 'Draper',
    notes: 'Basement is wired',
    wired: 'yes',
    ready: 'yes',
    gear: 'none',
    when: 'asap',
    photos: ''
  });
  assert.equal(submission.url, '/api/site-lead');
  assert.equal(submission.body.form, 'utah-theater');
  assert.equal(submission.body.email, 'ada@example.com');
  assert.equal(submission.body.name, 'Ada Lovelace');
  assert.equal(submission.body.phone, '(801) 555-0100');
  assert.equal(submission.body.city, 'Draper');
  assert.match(submission.details, /Utah home theater installation/);
  assert.match(submission.details, /City\/ZIP: Draper/);
  assert.equal(utah.isPlausiblePhone('(801) 555-0100'), true);
  assert.equal(utah.isPlausiblePhone('555-0100'), false);
  assert.equal(page.includes('app.kit.com/forms/'), false);

  const quote = fs.readFileSync(new URL('../../theater-quote/index.html', import.meta.url), 'utf8');
  assert.match(quote, /KIT_FORM_WARMUP\s+= '9802227'/);
  assert.match(quote, /url: '\/api\/site-lead'/);
  assert.equal(quote.includes('app.kit.com/forms/'), false);
});
