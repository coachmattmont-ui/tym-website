import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { applyClarity } from './clarity.js';
import { onRequest } from '../_middleware.js';

async function serve(url, html = '<html><head><meta charset="utf-8"><title>Tym</title></head><body>Hi</body></html>', type = 'text/html') {
  const response = await onRequest({
    request: new Request(url),
    env: {},
    next: async () => new Response(html, { headers: { 'content-type': type } }),
  });
  return response.text();
}

function clarityScript(html) {
  const marker = '<script id="tym-clarity" type="text/javascript">';
  const start = html.indexOf(marker);
  assert.notEqual(start, -1);
  return html.slice(start + marker.length, html.indexOf('</script>', start));
}

function run(html, hostname) {
  const inserted = [];
  const window = {};
  const document = {
    location: { hostname },
    createElement() { return {}; },
    getElementsByTagName() { return [{ parentNode: { insertBefore(node) { inserted.push(node); } } }]; },
  };
  vm.runInNewContext(clarityScript(html), { window, document });
  return { window, inserted };
}

test('Clarity is rendered once next to Google Analytics and loads on production', async () => {
  const html = await serve('https://tymhomes.com/');
  assert.equal(html.split('id="tym-clarity"').length - 1, 1);
  assert.ok(html.includes('<!-- End Google tag -->'));
  assert.ok(html.indexOf('id="tym-clarity"') > html.indexOf('<!-- End Google tag -->'));
  assert.equal(html.slice(html.indexOf('<!-- End Google tag -->') + '<!-- End Google tag -->'.length, html.indexOf('<!-- Microsoft Clarity -->')).trim(), '');
  assert.equal(applyClarity(html, new URL('https://tymhomes.com/')), html);
  const result = run(html, 'tymhomes.com');
  assert.equal(result.inserted.length, 1);
  assert.equal(result.inserted[0].src, 'https://www.clarity.ms/tag/1021wwyxiqe');
  assert.equal(result.inserted[0].async, 1);
  assert.doesNotMatch(clarityScript(html), /unmask|consent/i);

  const layout = fs.readFileSync(new URL('../../layout/index.html', import.meta.url), 'utf8');
  const existing = await serve('https://tymhomes.com/layout/', layout);
  assert.equal(existing.split('id="tym-clarity"').length - 1, 1);
  assert.equal(existing.slice(existing.indexOf('<!-- End Google tag -->') + '<!-- End Google tag -->'.length, existing.indexOf('<!-- Microsoft Clarity -->')).trim(), '');
});

test('Clarity does not load on Cloudflare preview hosts', async () => {
  for (const hostname of ['branch.tym-website.pages.dev', 'tym-website.pages.dev', 'pages.dev']) {
    const html = await serve('https://' + hostname + '/');
    const result = run(html, hostname);
    assert.equal(result.inserted.length, 0, hostname);
    assert.equal(result.window.clarity, undefined, hostname);
  }
});

test('internal dashboards and non-HTML responses do not receive Clarity', async () => {
  for (const path of ['/content', '/content/', '/content/index.html', '/funnels', '/funnels/', '/funnels-m9k4x7/']) {
    for (const host of ['tymhomes.com', 'branch.tym-website.pages.dev']) {
      const html = await serve('https://' + host + path);
      assert.doesNotMatch(html, /tym-clarity/, path);
      assert.match(html, /G-C44FWQVXVS/, path);
    }
  }
  assert.equal(await serve('https://tymhomes.com/data.json', '{}', 'application/json'), '{}');
  assert.equal(applyClarity('<p>fragment</p>', new URL('https://tymhomes.com/')), '<p>fragment</p>');
  assert.match(await serve('https://tymhomes.com/content-marketing/'), /id="tym-clarity"/);
});
