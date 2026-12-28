import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const DEST = '/learn/what-to-prewire-smart-home/';
const PREWIRE_PATHS = [
  '/how-to-prewire-surround-sound',
  '/how-to-prewire-surround-sound/',
  '/how-to-prewire-distributed-home-audio',
  '/how-to-prewire-distributed-home-audio/',
  '/how-to-prewire-video-distribution',
  '/how-to-prewire-video-distribution/',
  '/how-to-prewire-home-security',
  '/how-to-prewire-home-security/',
  '/how-to-prewire-surveillance-cameras',
  '/how-to-prewire-surveillance-cameras/',
  '/how-to-prewire-everything-else',
  '/how-to-prewire-everything-else/',
  '/how-to-prewire-your-smart-home-ebook',
  '/how-to-prewire-your-smart-home-ebook/',
  '/want-to-prewire-your-own-home-we-can-help',
  '/want-to-prewire-your-own-home-we-can-help/'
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
});

test('retired prewire ebook 301s in one hop to the Quick Guide PDF', () => {
  const { rules } = parseRedirects();
  const source = '/downloads/wire-your-smart-home.pdf';
  const dest = '/downloads/prewire-quick-guide.pdf';
  const matches = rules.filter((parts) => parts[0] === source);
  assert.equal(matches.length, 1, `${source} must have exactly one redirect rule`);
  assert.equal(matches[0][1], dest);
  assert.equal(matches[0][2], '301');
  assert.equal(matches[0][1].includes('?'), false);

  const firstSplat = rules.findIndex((parts) => parts[0].includes('*') || parts[0].includes(':'));
  const index = rules.findIndex((rule) => rule[0] === source);
  assert.ok(index >= 0 && index < firstSplat, `${source} must stay in the static section`);

  const bySource = new Map(rules.map((parts) => [parts[0], parts]));
  assert.equal(bySource.has(dest), false, 'Quick Guide PDF must not itself be a redirect source');
  assert.equal(fs.existsSync(new URL('../../downloads/wire-your-smart-home.pdf', import.meta.url)), false);
  assert.equal(fs.existsSync(new URL('../../downloads/prewire-quick-guide.pdf', import.meta.url)), true);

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

test('layout-beta 301s in one hop to the canonical /layout/ URL', () => {
  const { rules } = parseRedirects();
  const dest = '/layout/';
  const sources = ['/layout-beta', '/layout-beta/'];
  const bySource = new Map(rules.map((parts) => [parts[0], parts]));
  const firstSplat = rules.findIndex((parts) => parts[0].includes('*') || parts[0].includes(':'));
  assert.ok(firstSplat > 0);

  for (const source of sources) {
    const matches = rules.filter((parts) => parts[0] === source);
    assert.equal(matches.length, 1, `${source} must have exactly one redirect rule`);
    assert.equal(matches[0][1], dest, source);
    assert.equal(matches[0][2], '301', source);
    assert.equal(matches[0][1].includes('?'), false, source);
    const index = rules.findIndex((rule) => rule[0] === source);
    assert.ok(index >= 0 && index < firstSplat, `${source} must stay in the static section`);
  }

  assert.equal(bySource.has('/layout'), false, '/layout must serve 200, not redirect');
  assert.equal(bySource.has('/layout/'), false, '/layout/ must serve 200, not redirect');
  assert.equal(fs.existsSync(new URL('../../layout-beta/index.html', import.meta.url)), false);
  assert.equal(fs.existsSync(new URL('../../layout/index.html', import.meta.url)), true);

  const layout = fs.readFileSync(new URL('../../layout/index.html', import.meta.url), 'utf8');
  assert.match(layout, /rel="canonical" href="https:\/\/tymhomes\.com\/layout\/"/);
  assert.equal(layout.includes('/layout-beta'), false);

  const buy = fs.readFileSync(new URL('../../layout/buy/index.html', import.meta.url), 'utf8');
  assert.match(buy, /\/layout\/\?/);
  assert.equal(buy.includes('/layout-beta'), false);
});
