import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

const LIVE_GUIDES = [
  '/learn/how-to-wire-a-home-theater/',
  '/learn/what-to-prewire-smart-home/',
  '/learn/awol-ust-projector-cost/',
  '/learn/whats-next-for-tym/',
  '/home-theater-surround-sound/dolby-atmos/'
];

test('Learn hub keeps every live guide as a static HTML link', () => {
  const html = read('learn/index.html');
  LIVE_GUIDES.forEach((href) => {
    assert.match(html, new RegExp(`href="${href.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`));
  });
  assert.match(html, /class="feat-card"[^>]*href="\/learn\/how-to-wire-a-home-theater\/"|href="\/learn\/how-to-wire-a-home-theater\/"[^>]*class="feat-card"/);
  assert.match(html, /data-category="/);
  assert.match(html, /data-keywords="/);
  assert.match(html, /Add a new Learn card/);
  assert.match(html, /placeholder="Search posts, wiring, costs…"/);
  assert.match(html, />All Posts</);
  assert.match(html, />Quick Index</);
  assert.match(html, /Showing 5 of 5 posts/);
  assert.match(html, /No posts match that search/);
  assert.equal(/All guides/i.test(html), false);
  assert.equal(/Search guides/i.test(html), false);
  assert.equal(html.includes('learn-side-topics'), false);
  ['All', 'Home Theater', 'Prewire &amp; Wiring', 'Smart Home &amp; Audio', 'Costs &amp; Pricing'].forEach((label) => {
    assert.match(html, new RegExp(`>${label}<`));
  });
  assert.equal(/4\.1/.test(html), false);
  assert.equal(/google rating/i.test(html), false);
  assert.match(html, /src="\/assets\/learn-hub\.js/);
  assert.equal(html.includes('learn-card') && html.includes('<script>') && /learn-grid[\s\S]*innerHTML/.test(html), false);
});

test('Learn hub cards stay in the raw HTML instead of a JS-only render', () => {
  const html = read('learn/index.html');
  const grid = html.match(/<div class="learn-grid" id="learn-grid"[\s\S]*?<\/div>\s*<div class="learn-empty"/);
  assert.ok(grid, 'learn grid is missing from static HTML');
  const cards = [...grid[0].matchAll(/<a class="learn-card"[^>]*>/g)];
  assert.equal(cards.length, 4);
  cards.forEach((match) => {
    assert.match(match[0], /href="/);
    assert.match(match[0], /data-category="/);
    assert.match(match[0], /data-keywords="/);
  });
});
