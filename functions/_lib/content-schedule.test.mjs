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

test('content board stays private and robots.txt disallows /content/', () => {
  const html = read('content/index.html');
  assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
  assert.match(html, /\/content\/schedule\.json/);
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
