import assert from 'node:assert/strict';
import test from 'node:test';
import { onRequest } from '../_middleware.js';

function ctx(url) {
  return {
    request: new Request(url),
    env: {},
    next: async () => new Response('ok', { status: 200, headers: { 'content-type': 'text/plain' } })
  };
}

test('new.tymhomes.com 301s to the apex host with the same path and query', async () => {
  const res = await onRequest(ctx('https://new.tymhomes.com/learn/?utm_source=old'));
  assert.equal(res.status, 301);
  assert.equal(res.headers.get('location'), 'https://tymhomes.com/learn/?utm_source=old');
});

test('www.tymhomes.com still 301s to the apex host', async () => {
  const res = await onRequest(ctx('https://www.tymhomes.com/portfolio/'));
  assert.equal(res.status, 301);
  assert.equal(res.headers.get('location'), 'https://tymhomes.com/portfolio/');
});

test('known WordPress post IDs 301 from the homepage query string', async () => {
  const portfolio = await onRequest(ctx('https://tymhomes.com/?p=6803&utm_source=wp'));
  assert.equal(portfolio.status, 301);
  assert.equal(portfolio.headers.get('location'), 'https://tymhomes.com/portfolio/?utm_source=wp');

  const preview = await onRequest(ctx('https://68a78994.tym-website.pages.dev/?p=6803'));
  assert.equal(preview.status, 301);
  assert.equal(preview.headers.get('location'), 'https://68a78994.tym-website.pages.dev/portfolio/');

  const article = await onRequest(ctx('https://tymhomes.com/?p=9218'));
  assert.equal(article.status, 301);
  assert.equal(article.headers.get('location'), 'https://tymhomes.com/what-is-audio-downmixing/');
});

test('unrelated homepage queries are not redirected by post ID handling', async () => {
  const res = await onRequest(ctx('https://tymhomes.com/?hp=a'));
  assert.equal(res.status, 200);
});
