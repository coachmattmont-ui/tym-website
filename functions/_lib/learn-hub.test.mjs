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
  '/learn/dolby-atmos-5-1-2-vs-5-1-4-vs-7-2-4/',
  '/learn/how-to-wire-a-home-theater/',
  '/learn/what-to-prewire-smart-home/',
  '/learn/awol-ust-projector-cost/',
  '/learn/whats-next-for-tym/',
  '/home-theater-surround-sound/dolby-atmos/',
  '/how-much-does-control4-audio-cost/',
  '/how-much-does-savant-audio-cost/',
  '/how-much-does-a-media-rack-cost/',
  '/how-much-does-home-audio-cost/',
  '/how-to-wire-speakers-for-your-home-audio/',
  '/what-to-look-for-in-home-theater-seating/',
  '/home-theater-surround-sound/dolby-atmos/dolby-atmos-movies-on-blu-ray/',
  '/how-to-prewire-surveillance-cameras/',
  '/how-to-prewire-home-security/',
  '/how-much-does-a-smart-home-system-cost/',
  '/control4-vs-savant-which-is-better/',
  '/audio-zones-vs-rooms/',
  '/can-you-install-a-smart-home-in-an-existing-home/',
  '/how-to-prewire-distributed-home-audio/',
  '/how-to-prewire-video-distribution/',
  '/why-its-best-to-keep-home-audio-and-surround-systems-separate/',
  '/what-is-video-distribution/',
  '/what-is-audio-downmixing/',
  '/home-theater/4k-ultra-hd-blu-rays/',
  '/how-to-add-amazon-alexa-to-a-control4-system/'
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
  assert.match(html, />Popular Posts</);
  assert.match(html, /id="learn-search-toggle"/);
  assert.match(html, /aria-label="Search posts"/);
  assert.match(html, /Swap a Popular Posts link/);
  const popular = html.match(/<ul class="learn-jump">[\s\S]*?<\/ul>/);
  assert.ok(popular, 'Popular Posts list is missing');
  assert.match(popular[0], /href="\/learn\/how-to-wire-a-home-theater\/"/);
  assert.match(popular[0], /href="\/learn\/what-to-prewire-smart-home\/"/);
  assert.match(popular[0], /href="\/home-theater-surround-sound\/dolby-atmos\/"/);
  assert.match(popular[0], /href="\/learn\/awol-ust-projector-cost\/"/);
  assert.equal(popular[0].includes('/learn/whats-next-for-tym/'), false);
  assert.match(html, /href="\/learn\/whats-next-for-tym\/"/);
  assert.match(html, /href="\/guides\/"/);
  assert.match(html, /href="\/layout\/"/);
  assert.match(html, /href="\/design-service\/"/);
  assert.match(html, />Free Guides</);
  assert.match(html, />Layout Tool</);
  assert.match(html, />Design Service</);
  assert.equal(html.includes('Build My Layout - $29'), false);
  assert.match(html, /Showing 26 of 26 posts/);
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
  assert.equal(cards.length, 25);
  cards.forEach((match) => {
    assert.match(match[0], /href="/);
    assert.match(match[0], /data-category="/);
    assert.match(match[0], /data-keywords="/);
  });
});
