import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const DEST = '/learn/what-to-prewire-smart-home/';
const THEATER_WIRE_DEST = '/learn/how-to-wire-a-home-theater/';
const PREWIRE_PATHS = [
  '/how-to-prewire-everything-else',
  '/how-to-prewire-everything-else/',
  '/how-to-prewire-your-smart-home-ebook',
  '/how-to-prewire-your-smart-home-ebook/',
  '/want-to-prewire-your-own-home-we-can-help',
  '/want-to-prewire-your-own-home-we-can-help/'
];
const SURROUND_PREWIRE_PATHS = [
  '/how-to-prewire-surround-sound',
  '/how-to-prewire-surround-sound/'
];
const REVIVED_PATHS = [
  '/how-much-does-control4-audio-cost',
  '/how-much-does-control4-audio-cost/',
  '/how-much-does-savant-audio-cost',
  '/how-much-does-savant-audio-cost/',
  '/how-much-does-a-media-rack-cost',
  '/how-much-does-a-media-rack-cost/',
  '/how-much-does-home-audio-cost',
  '/how-much-does-home-audio-cost/',
  '/how-to-wire-speakers-for-your-home-audio',
  '/how-to-wire-speakers-for-your-home-audio/',
  '/what-to-look-for-in-home-theater-seating',
  '/what-to-look-for-in-home-theater-seating/',
  '/home-theater-surround-sound/dolby-atmos/dolby-atmos-movies-on-blu-ray',
  '/home-theater-surround-sound/dolby-atmos/dolby-atmos-movies-on-blu-ray/',
  '/how-to-prewire-surveillance-cameras',
  '/how-to-prewire-surveillance-cameras/',
  '/how-to-prewire-home-security',
  '/how-to-prewire-home-security/',
  '/how-much-does-a-smart-home-system-cost',
  '/how-much-does-a-smart-home-system-cost/',
  '/control4-vs-savant-which-is-better',
  '/control4-vs-savant-which-is-better/',
  '/audio-zones-vs-rooms',
  '/audio-zones-vs-rooms/',
  '/can-you-install-a-smart-home-in-an-existing-home',
  '/can-you-install-a-smart-home-in-an-existing-home/',
  '/how-to-prewire-distributed-home-audio',
  '/how-to-prewire-distributed-home-audio/',
  '/how-to-prewire-video-distribution',
  '/how-to-prewire-video-distribution/',
  '/why-its-best-to-keep-home-audio-and-surround-systems-separate',
  '/why-its-best-to-keep-home-audio-and-surround-systems-separate/',
  '/what-is-video-distribution',
  '/what-is-video-distribution/',
  '/what-is-audio-downmixing',
  '/what-is-audio-downmixing/',
  '/portfolio',
  '/portfolio/',
  '/home-theater/4k-ultra-hd-blu-rays',
  '/home-theater/4k-ultra-hd-blu-rays/',
  '/how-to-add-amazon-alexa-to-a-control4-system',
  '/how-to-add-amazon-alexa-to-a-control4-system/'
];

function parseRedirects() {
  const raw = fs.readFileSync(new URL('../../_redirects', import.meta.url), 'utf8');
  const rules = raw
    .split('\n')
    .filter((line) => line.trim() && !line.trim().startsWith('#'))
    .map((line) => line.trim().split(/\s+/));
  return { raw, rules };
}

test('old prewire URLs 301 in one hop to the 2027 Learn article', () => {
  const { rules } = parseRedirects();
  const sources = rules.map((parts) => parts[0]);
  const counts = new Map();
  for (const source of sources) counts.set(source, (counts.get(source) || 0) + 1);

  const firstSplat = rules.findIndex((parts) => parts[0].includes('*') || parts[0].includes(':'));
  assert.ok(firstSplat > 0);

  const bySource = new Map(rules.map((parts) => [parts[0], parts]));
  assert.equal(bySource.has(DEST), false, 'destination must not itself be a redirect source');
  assert.equal(bySource.has('/learn/what-to-prewire-smart-home'), false);

  const destPage = fs.readFileSync(new URL('../../learn/what-to-prewire-smart-home/index.html', import.meta.url), 'utf8');
  assert.match(destPage, /rel="canonical" href="https:\/\/tymhomes\.com\/learn\/what-to-prewire-smart-home\/"/);

  for (const source of PREWIRE_PATHS) {
    assert.equal(counts.get(source), 1, `${source} must have exactly one redirect rule`);
    const parts = bySource.get(source);
    assert.ok(parts, source);
    assert.equal(parts[1], DEST, source);
    assert.equal(parts[2], '301', source);
    assert.equal(parts[1].includes('?'), false, source);
    assert.notEqual(parts[1], '/guides/', source);
    const index = rules.findIndex((rule) => rule[0] === source);
    assert.ok(index >= 0 && index < firstSplat, `${source} must stay in the static section`);
  }

  const leftoverGuides = rules.filter((parts) => PREWIRE_PATHS.includes(parts[0]) && parts[1] === '/guides/');
  assert.deepEqual(leftoverGuides, []);

  for (const source of SURROUND_PREWIRE_PATHS) {
    assert.equal(counts.get(source), 1, `${source} must have exactly one redirect rule`);
    const parts = bySource.get(source);
    assert.ok(parts, source);
    assert.equal(parts[1], THEATER_WIRE_DEST, source);
    assert.equal(parts[2], '301', source);
  }
});

test('revived old blog URLs are live pages, not redirects', () => {
  const { rules } = parseRedirects();
  const bySource = new Map(rules.map((parts) => [parts[0], parts]));
  for (const source of REVIVED_PATHS) {
    assert.equal(bySource.has(source), false, `${source} must not redirect`);
  }
  assert.equal(bySource.get('/home-security-systems/')[1], '/how-to-prewire-home-security/');
  assert.equal(bySource.get('/home-security-systems/')[2], '301');
  assert.equal(bySource.get('/home-security-systems')[1], '/how-to-prewire-home-security/');
  assert.equal(bySource.get('/home-security-systems')[2], '301');
  assert.equal(fs.existsSync(new URL('../../what-is-audio-downmixing/index.html', import.meta.url)), true);
  assert.equal(fs.existsSync(new URL('../../portfolio/index.html', import.meta.url)), true);
});

test('redirect sources include slash pairs, 301 once, and never chain', () => {
  const { rules } = parseRedirects();
  const sources = rules.map((parts) => parts[0]);
  const bySource = new Map(rules.map((parts) => [parts[0], parts]));
  const counts = new Map();
  for (const source of sources) counts.set(source, (counts.get(source) || 0) + 1);
  const firstSplat = rules.findIndex((parts) => parts[0].includes('*') || parts[0].includes(':'));
  assert.ok(firstSplat > 0);

  for (const parts of rules) {
    assert.equal(parts[2], '301', parts[0]);
    assert.equal(counts.get(parts[0]), 1, parts[0]);
    assert.equal(parts[1].includes('?'), false, parts[0]);
    if (!parts[1].startsWith('http') && parts[1] !== '/' && !parts[1].endsWith('.pdf') && !parts[1].endsWith('.js')) {
      assert.equal(parts[1].endsWith('/'), true, `${parts[0]} dest needs trailing slash`);
    }
    if (!parts[1].startsWith('http')) {
      assert.equal(bySource.has(parts[1]), false, `${parts[0]} -> ${parts[1]} is a chain`);
    }
    const directory = !parts[0].startsWith('http') && !parts[0].includes('*') && !/\.(pdf|jpg|js|png)$/.test(parts[0]);
    if (directory) {
      const twin = parts[0].endsWith('/') ? parts[0].slice(0, -1) : parts[0] + '/';
      assert.equal(bySource.has(twin), true, `${parts[0]} is missing slash twin ${twin}`);
      assert.equal(bySource.get(twin)[1], parts[1], twin);
      const index = rules.findIndex((rule) => rule[0] === parts[0]);
      assert.ok(index >= 0 && index < firstSplat, `${parts[0]} must stay in the static section`);
    }
  }

  const required = {
    '/contact/': '/quote-tool/',
    '/contact': '/quote-tool/',
    '/blog/': '/learn/',
    '/blog': '/learn/',
    '/smart-home-automation/media-distribution/': '/what-is-video-distribution/',
    '/seating-matters-in-a-home-theater/': '/what-to-look-for-in-home-theater-seating/',
    '/home-audio-systems/': '/how-much-does-home-audio-cost/',
    '/flatscreen-tv-vs-projection-which-is-better/': '/theater/',
    '/home-theater-surround-sound/': '/home-theater-surround-sound/dolby-atmos/',
    '/prewire-design-service/': '/design-service/',
    '/security-packages/': '/how-to-prewire-home-security/',
    '/privacy-policy-2/': '/guides/',
    '/terms-conditions/': '/guides/',
    '/project/*': '/portfolio/',
    '/blog/*': '/learn/'
  };
  for (const [source, dest] of Object.entries(required)) {
    assert.equal(bySource.get(source)[1], dest, source);
  }
});

test('retired prewire ebook 301s in one hop to the checklist PDF', () => {
  const { rules } = parseRedirects();
  const source = '/downloads/wire-your-smart-home.pdf';
  const dest = '/downloads/smart-home-prewire-checklist.pdf';
  const matches = rules.filter((parts) => parts[0] === source);
  assert.equal(matches.length, 1, `${source} must have exactly one redirect rule`);
  assert.equal(matches[0][1], dest);
  assert.equal(matches[0][2], '301');
  assert.equal(matches[0][1].includes('?'), false);

  const firstSplat = rules.findIndex((parts) => parts[0].includes('*') || parts[0].includes(':'));
  const index = rules.findIndex((rule) => rule[0] === source);
  assert.ok(index >= 0 && index < firstSplat, `${source} must stay in the static section`);

  const bySource = new Map(rules.map((parts) => [parts[0], parts]));
  assert.equal(bySource.has(dest), false, 'checklist PDF must not itself be a redirect source');
  assert.equal(bySource.get('/downloads/prewire-quick-guide.pdf')[1], dest);
  assert.equal(bySource.get('/downloads/prewire-quick-guide-2027.pdf')[1], dest);
  assert.equal(bySource.get('/free-bundle/')[1], '/learn/what-to-prewire-smart-home/');
  assert.equal(fs.existsSync(new URL('../../downloads/wire-your-smart-home.pdf', import.meta.url)), false);
  assert.equal(fs.existsSync(new URL('../../downloads/smart-home-prewire-checklist.pdf', import.meta.url)), true);

  const htmlFiles = [
    '../../guides/index.html',
    '../../free-bundle/index.html',
    '../../learn/what-to-prewire-smart-home/index.html'
  ];
  for (const rel of htmlFiles) {
    const html = fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
    assert.equal(html.includes('wire-your-smart-home'), false, rel);
  }
});

test('layout-beta URLs 301 in one hop to the canonical /layout/ tool', () => {
  const { rules } = parseRedirects();
  const bySource = new Map(rules.map((parts) => [parts[0], parts]));
  const firstSplat = rules.findIndex((parts) => parts[0].includes('*') || parts[0].includes(':'));
  assert.ok(firstSplat > 0);

  for (const source of ['/layout-beta', '/layout-beta/']) {
    const parts = bySource.get(source);
    assert.ok(parts, source);
    assert.equal(parts[1], '/layout/');
    assert.equal(parts[2], '301');
    assert.equal(parts[1].includes('?'), false);
    const index = rules.findIndex((rule) => rule[0] === source);
    assert.ok(index >= 0 && index < firstSplat, `${source} must stay in the static section`);
  }

  assert.equal(bySource.has('/layout'), false);
  assert.equal(bySource.has('/layout/'), false);
  assert.equal(fs.existsSync(new URL('../../layout-beta/index.html', import.meta.url)), false);
  assert.equal(fs.existsSync(new URL('../../layout/index.html', import.meta.url)), true);

  const buy = fs.readFileSync(new URL('../../layout/buy/index.html', import.meta.url), 'utf8');
  assert.match(buy, /\/layout\/\?/);
  assert.equal(buy.includes('/layout-beta/'), false);
  assert.match(buy, /rel="canonical" href="https:\/\/tymhomes\.com\/layout\/"/);
});
