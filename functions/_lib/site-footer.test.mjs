import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { applySiteFooter, extractSiteFooter, siteFooterHtml } from './site-footer.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SKIP = new Set([
  'content/index.html',
  'funnels/index.html',
  'funnels-m9k4x7/index.html',
  'layout/buy/index.html'
]);

function htmlFiles(dir = ROOT, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) htmlFiles(full, acc);
    else if (entry.name.endsWith('.html')) acc.push(full);
  }
  return acc;
}

function rel(file) {
  return path.relative(ROOT, file).split(path.sep).join('/');
}

test('canonical footer includes Utah Installations and the renamed landscape link', () => {
  const footer = siteFooterHtml();
  assert.match(footer, /<div class="footer-heading"><a href="\/utah\/">Utah Installations<\/a><\/div>/);
  assert.match(footer, /href="\/utah\/home-theater-installation\/">Utah Home Theater Install</);
  assert.match(footer, /href="\/utah\/landscape-speakers\/">Utah Landscape Speakers</);
  assert.equal(footer.includes('>Landscape Speakers<'), false);
  assert.equal(footer.includes('data-hp='), false);
  assert.match(siteFooterHtml({ trackHp: true }), /class="quote-btn" data-hp="secondary"/);
});

test('applySiteFooter rewrites public footers and leaves dashboards alone', () => {
  const about = fs.readFileSync(path.join(ROOT, 'about/index.html'), 'utf8');
  const rewritten = applySiteFooter(about);
  assert.equal(extractSiteFooter(rewritten), siteFooterHtml());
  assert.match(rewritten, /\/assets\/site-footer\.css/);
  assert.equal(applySiteFooter(rewritten), rewritten);

  const home = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const homeOut = applySiteFooter(home);
  assert.equal(extractSiteFooter(homeOut), siteFooterHtml({ trackHp: true }));

  const dealer = fs.readFileSync(path.join(ROOT, 'dealer/index.html'), 'utf8');
  const dealerOut = applySiteFooter(dealer);
  assert.match(dealerOut, /<footer class="author">— Aussie K Lighting<\/footer>/);
  assert.equal(extractSiteFooter(dealerOut), siteFooterHtml());

  const dashboard = fs.readFileSync(path.join(ROOT, 'content/index.html'), 'utf8');
  assert.equal(applySiteFooter(dashboard), dashboard);
});

test('every public HTML page uses the canonical footer', () => {
  const canonical = siteFooterHtml();
  const homepage = siteFooterHtml({ trackHp: true });
  const css = fs.readFileSync(path.join(ROOT, 'assets/site-footer.css'), 'utf8');
  assert.match(css, /html body footer\.footer \.footer-grid\.footer-grid/);
  assert.match(css, /grid-template-columns:1\.5fr 1fr 1fr 1fr 1\.15fr/);

  for (const file of htmlFiles()) {
    const name = rel(file);
    const html = fs.readFileSync(file, 'utf8');
    if (SKIP.has(name)) {
      assert.equal(extractSiteFooter(html), '', name + ' should stay without the public footer');
      continue;
    }
    const footer = extractSiteFooter(html);
    assert.ok(footer, name + ' is missing the public footer');
    if (name === 'index.html' || name === 'home-a.html') {
      assert.equal(footer, homepage, name + ' footer drifted from the homepage canonical footer');
    } else {
      assert.equal(footer, canonical, name + ' footer drifted from the canonical footer');
    }
    assert.match(html, /\/assets\/site-footer\.css/, name + ' is missing site-footer.css');
    assert.equal(html.includes('href="/utah/landscape-speakers/">Landscape Speakers<'), false);
    const served = applySiteFooter(html);
    assert.equal(
      extractSiteFooter(served),
      name === 'index.html' || name === 'home-a.html' ? homepage : canonical
    );
  }
});
