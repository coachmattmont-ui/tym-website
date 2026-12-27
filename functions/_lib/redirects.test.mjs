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
