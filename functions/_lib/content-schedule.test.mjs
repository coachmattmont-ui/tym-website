import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const STATUSES = new Set(['Active', 'Up Next', 'Manual / On-Demand', 'Queued']);
const GROUPS = new Set(['Daily/Weekday', 'Weekly', 'Monthly']);

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

test('content/schedule.json has the weekly board structure', () => {
  const data = JSON.parse(read('content/schedule.json'));
  assert.equal(typeof data.updatedAt, 'string');
  assert.ok(data.updatedAt.length > 0);
  assert.equal(typeof data.weekLabel, 'string');
  assert.ok(data.weekLabel.length > 0);
  assert.equal(typeof data.timezone, 'string');
  assert.ok(data.timezone.length > 0);

  assert.ok(Array.isArray(data.prepItems) && data.prepItems.length > 0);
  const prepIds = new Set();
  data.prepItems.forEach((item) => {
    assert.equal(typeof item.id, 'string');
    assert.ok(item.id.length > 0);
    assert.equal(prepIds.has(item.id), false, `duplicate prep id ${item.id}`);
    prepIds.add(item.id);
    assert.equal(typeof item.title, 'string');
    assert.ok(item.title.length > 0);
    assert.equal(typeof item.tag, 'string');
    assert.ok(item.tag.length > 0);
  });

  assert.ok(Array.isArray(data.cadence) && data.cadence.length > 0);
  const cadenceIds = new Set();
  data.cadence.forEach((item) => {
    assert.equal(typeof item.id, 'string');
    assert.equal(cadenceIds.has(item.id), false, `duplicate cadence id ${item.id}`);
    cadenceIds.add(item.id);
    assert.equal(GROUPS.has(item.group), true, item.group);
    assert.equal(typeof item.name, 'string');
    assert.equal(typeof item.when, 'string');
    assert.equal(STATUSES.has(item.status), true, item.status);
    assert.equal(typeof item.detail, 'string');
  });

  assert.ok(Array.isArray(data.channels) && data.channels.length > 0);
  const channelIds = new Set();
  data.channels.forEach((channel) => {
    assert.equal(typeof channel.id, 'string');
    assert.equal(channelIds.has(channel.id), false, `duplicate channel id ${channel.id}`);
    channelIds.add(channel.id);
    assert.equal(typeof channel.name, 'string');
    assert.equal(STATUSES.has(channel.status), true, channel.status);
    assert.ok(Array.isArray(channel.items) && channel.items.length > 0);
    channel.items.forEach((item) => {
      assert.equal(typeof item.label, 'string');
      assert.equal(typeof item.text, 'string');
    });
  });
});

test('content/metrics.json stores append-only verified weekly KPIs', () => {
  const data = JSON.parse(read('content/metrics.json'));
  assert.equal(typeof data.updatedAt, 'string');
  assert.equal(data.timezone, 'MT');
  assert.ok(Array.isArray(data.weeks) && data.weeks.length >= 2);

  const starts = data.weeks.map((week) => week.weekStart);
  assert.deepEqual(starts, [...starts].sort());
  assert.equal(new Set(starts).size, starts.length);

  data.weeks.forEach((week) => {
    assert.equal(typeof week.weekStart, 'string');
    assert.equal(typeof week.label, 'string');
    ['instagram', 'tiktok', 'youtube', 'pinterest', 'x', 'kit', 'site'].forEach((channel) => {
      assert.equal(typeof week[channel], 'object');
    });
  });

  const prior = data.weeks.find((week) => week.weekStart === '2026-12-13');
  const current = data.weeks.find((week) => week.weekStart === '2026-12-20');
  assert.ok(prior);
  assert.ok(current);
  assert.equal(prior.label, 'Dec 13–19');
  assert.equal(current.label, 'Dec 20–26');
  assert.equal(current.partial, true);

  assert.equal(prior.instagram.followers, null);
  assert.equal(prior.tiktok.followers, null);
  assert.equal(prior.pinterest.followers, null);
  assert.equal(prior.x.followers, null);
  assert.equal(prior.kit.openRate, null);

  assert.equal(current.instagram.followers, 53182);
  assert.equal(current.instagram.netFollowers, 78);
  assert.equal(current.instagram.views, 106324);
  assert.equal(prior.instagram.views, 1157);
  assert.equal(current.instagram.reach, 70629);
  assert.equal(prior.instagram.reach, 1787);
  assert.equal(current.instagram.engaged, 695);
  assert.equal(prior.instagram.engaged, 75);

  assert.equal(current.tiktok.followers, 118056);
  assert.equal(current.tiktok.netFollowers, 8);
  assert.equal(prior.tiktok.netFollowers, -43);
  assert.equal(current.tiktok.views, 107053);
  assert.equal(prior.tiktok.views, 38463);
  assert.equal(current.tiktok.profileViews, 787);
  assert.equal(prior.tiktok.profileViews, 186);

  assert.equal(current.youtube.subscribers, 57700);
  assert.equal(current.youtube.netSubscribers, 9);
  assert.equal(current.youtube.views, 47726);
  assert.equal(prior.youtube.views, 89847);

  assert.equal(current.pinterest.followers, 5650);
  assert.equal(current.pinterest.impressions, 33387);
  assert.equal(current.pinterest.outboundClicks, 18);
  assert.equal(prior.pinterest.impressions, 49240);
  assert.equal(prior.pinterest.outboundClicks, 23);

  assert.equal(current.x.followers, 1634);
  assert.equal(current.x.posts, 72);
  assert.equal(prior.x.posts, 0);
  assert.equal(current.x.impressions, 1854);
  assert.equal(current.x.likes, 16);
  assert.equal(current.x.replies, 22);

  assert.equal(current.kit.activeSubscribers, 137);
  assert.equal(current.kit.newSubscribers, 5);
  assert.equal(prior.kit.newSubscribers, 0);
  assert.equal(current.kit.netSubscribers, -4);
  assert.equal(current.kit.openRate, 62.5);
  assert.equal(current.kit.clickRate, 4.17);

  assert.equal(current.site.layoutViews, 40);
  assert.equal(prior.site.layoutViews, 21);
  assert.equal(current.site.ctaClicks, 16);
  assert.equal(prior.site.ctaClicks, 9);
  assert.equal(current.site.checkoutStarts, 3);
  assert.equal(prior.site.checkoutStarts, 0);
  assert.equal(current.site.purchases, 0);
  assert.equal(current.site.searchClicks, 5);
  assert.equal(current.site.searchImpressions, 400);
  assert.equal(prior.site.searchClicks, 3);
  assert.equal(prior.site.searchImpressions, 257);
});

test('content board stays private and robots.txt disallows /content/', () => {
  const html = read('content/index.html');
  assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
  assert.match(html, /\/content\/schedule\.json/);
  assert.match(html, /\/content\/metrics\.json/);
  assert.match(html, /Weekly Scoreboard/);
  assert.match(html, /href="\/funnels-m9k4x7\/"/);
  assert.match(html, /href="\/club-shop\/"/);
  assert.match(html, /href="\/learn\/"/);
  assert.match(html, /href="\/layout\/"/);
  assert.match(read('robots.txt'), /Disallow: \/content\//);
  assert.equal(read('sitemap.xml').includes('/content'), false);
  assert.equal(read('index.html').includes('/content/'), false);
  assert.match(read('_headers'), /\/content\//);
  assert.match(read('_headers'), /X-Robots-Tag: noindex, nofollow/);
});
