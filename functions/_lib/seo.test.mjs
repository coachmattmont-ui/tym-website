import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const LD_RE = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
const SAME_AS = [
  'https://www.youtube.com/@SmartHomeBrothers',
  'https://www.instagram.com/smarthomebrothers/',
  'https://www.tiktok.com/@smarthomebrothers',
  'https://www.facebook.com/smarthomebrothers/',
  'https://x.com/Smart_Home_Bros',
  'https://www.linkedin.com/company/tym-smart-homes-home-theaters/',
  'https://www.reddit.com/user/Turbulent_Soil189/',
  'https://www.pinterest.com/smarthomebrothers/',
  'https://www.skool.com/smarthomeclub/about'
];
const FORBIDDEN = [
  /\bCAD\b/i,
  /CAD drawings/i,
  /15\+\s*years/i,
  /3 brothers/i,
  /three brothers/i
];

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function htmlFiles(dir = ROOT, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) htmlFiles(full, acc);
    else if (entry.name.endsWith('.html')) acc.push(full);
  }
  return acc;
}

function jsonLdBlocks(html) {
  return [...html.matchAll(LD_RE)].map((match) => match[1]);
}

function parseJsonLd(html, label) {
  return jsonLdBlocks(html).map((raw, index) => {
    try {
      return JSON.parse(raw);
    } catch (error) {
      throw new Error(`${label} JSON-LD block ${index} is not valid JSON: ${error.message}`);
    }
  });
}

function walk(value, visit) {
  if (Array.isArray(value)) {
    value.forEach((item) => walk(item, visit));
    return;
  }
  if (value && typeof value === 'object') {
    visit(value);
    Object.values(value).forEach((item) => walk(item, visit));
  }
}

function typesOf(node) {
  const type = node['@type'];
  return Array.isArray(type) ? type : type ? [type] : [];
}

function findByType(docs, type) {
  const found = [];
  docs.forEach((doc) => walk(doc, (node) => {
    if (typesOf(node).includes(type)) found.push(node);
  }));
  return found;
}

function areaServedText(value) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(areaServedText).join(' ');
  return [value.name, value['@id'], value.addressCountry].filter(Boolean).join(' ');
}

test('llms.txt is present and states the current brand, offers, and channels', () => {
  const text = read('llms.txt');
  assert.match(text, /^# Tym, LLC \/ SmartHome Brothers by TYM/m);
  assert.match(text, /design@tymhomes\.com/);
  assert.match(text, /\(801\) 783-1958/);
  assert.match(text, /https:\/\/tymhomes\.com\//);
  assert.match(text, /since 2009/);
  assert.match(text, /Matt Montgomery and Greg Montgomery/);
  assert.match(text, /https:\/\/tymhomes\.com\/quote-tool\//);
  assert.match(text, /https:\/\/tymhomes\.com\/guides\//);
  assert.match(text, /https:\/\/tymhomes\.com\/free-bundle\//);
  assert.match(text, /https:\/\/tymhomes\.com\/learn\//);
  assert.match(text, /https:\/\/tymhomes\.com\/club\//);
  assert.match(text, /https:\/\/www\.skool\.com\/smarthomeclub\/about/);
  assert.match(text, /https:\/\/tymhomes\.com\/layout\//);
  assert.match(text, /\$29/);
  assert.match(text, /smart home planning only/i);
  assert.match(text, /https:\/\/calendly\.com\/smartdesigns\/design-service-call/);
  assert.match(text, /\$150/);
  assert.match(text, /https:\/\/tymhomes\.com\/design-service\//);
  assert.match(text, /\$10,000/);
  assert.match(text, /40 hours/);
  assert.match(text, /\$250\/hr/);
  assert.match(text, /Design \+ Equipment/);
  assert.match(text, /Select Turnkey Installations/);
  assert.match(text, /\$197\/hr/);
  assert.match(text, /https:\/\/tymhomes\.com\/theater\//);
  assert.match(text, /https:\/\/tymhomes\.com\/smart-home\//);
  assert.match(text, /https:\/\/tymhomes\.com\/about\//);
  assert.match(text, /https:\/\/tymhomes\.com\/portfolio\//);
  assert.match(text, /https:\/\/tymhomes\.com\/faq\//);
  SAME_AS.forEach((url) => assert.match(text, new RegExp(url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))));
  FORBIDDEN.forEach((pattern) => assert.equal(pattern.test(text), false, `llms.txt matched ${pattern}`));
  assert.equal(/theater layout/i.test(text), false);
  assert.equal(/Josh\.ai prices?/i.test(text), false);
  assert.equal(/\$150\/hr/.test(text), false);
});

test('every JSON-LD block on the site parses as strict JSON', () => {
  const files = htmlFiles();
  assert.ok(files.length > 0);
  let blocks = 0;
  for (const file of files) {
    const rel = path.relative(ROOT, file);
    const parsed = parseJsonLd(fs.readFileSync(file, 'utf8'), rel);
    blocks += parsed.length;
    parsed.forEach((doc) => {
      assert.equal(typeof doc, 'object');
      assert.ok(doc['@context'] || doc['@graph'], `${rel} JSON-LD is missing @context`);
    });
  }
  assert.ok(blocks >= 12, `expected JSON-LD on the SEO pages, found ${blocks} blocks`);
});

test('homepage variants publish Organization sameAs and business facts', () => {
  for (const file of ['index.html', 'home-a.html']) {
    const docs = parseJsonLd(read(file), file);
    const orgs = findByType(docs, 'Organization');
    const businesses = findByType(docs, 'HomeAndConstructionBusiness');
    assert.ok(orgs.length >= 1, `${file} is missing Organization`);
    assert.ok(businesses.length >= 1, `${file} is missing HomeAndConstructionBusiness`);
    [...orgs, ...businesses].forEach((node) => {
      assert.equal(node.foundingDate, '2009');
      assert.equal(node.telephone, '+1-801-783-1958');
      assert.equal(node.email, 'design@tymhomes.com');
      const area = areaServedText(node.areaServed);
      assert.match(area, /United States|US/);
      SAME_AS.forEach((url) => assert.ok((node.sameAs || []).includes(url), `${file} missing sameAs ${url}`));
    });
    assert.equal(orgs[0]['@id'], 'https://tymhomes.com/#organization');
  }
});

test('service, about, club, and learn pages publish the requested JSON-LD', () => {
  const theater = parseJsonLd(read('theater/index.html'), 'theater');
  const theaterService = findByType(theater, 'Service')[0];
  assert.equal(theaterService.name, 'Home Theater Design & Consulting');
  assert.equal(theaterService.url, 'https://tymhomes.com/theater/');
  assert.equal(theaterService.areaServed, 'US');
  assert.equal(theaterService.provider['@id'], 'https://tymhomes.com/#organization');
  const theaterFaq = findByType(theater, 'FAQPage')[0];
  assert.ok(theaterFaq, 'theater page is missing FAQPage JSON-LD');
  assert.equal(theaterFaq.mainEntity.length, 6);
  assert.equal(theaterFaq.mainEntity[0].name, 'Do I need a Design Call if I already know what gear I want?');
  assert.equal(findByType(theater, 'AggregateRating').length, 0);

  const smart = parseJsonLd(read('smart-home/index.html'), 'smart-home');
  const smartService = findByType(smart, 'Service')[0];
  assert.equal(smartService.name, 'Smart Home Design, Planning, and Equipment');
  assert.equal(smartService.url, 'https://tymhomes.com/smart-home/');
  assert.equal(smartService.areaServed, 'US');
  assert.equal(smartService.provider['@id'], 'https://tymhomes.com/#organization');
  const smartFaq = findByType(smart, 'FAQPage')[0];
  assert.ok(smartFaq, 'smart-home page is missing FAQPage JSON-LD');
  assert.equal(smartFaq.mainEntity.length, 6);
  assert.equal(smartFaq.mainEntity[0].name, 'Where should I start if I don’t know what I want yet?');
  assert.equal(findByType(smart, 'AggregateRating').length, 0);

  const design = parseJsonLd(read('design-service/index.html'), 'design-service');
  const designService = findByType(design, 'Service')[0];
  assert.equal(designService.name, '30-Minute Design Call');
  assert.equal(designService.url, 'https://tymhomes.com/design-service/');
  assert.equal(designService.provider['@id'], 'https://tymhomes.com/#organization');
  assert.equal(designService.areaServed, 'US');
  const offerNames = [];
  walk(designService, (node) => {
    if (typesOf(node).includes('Offer') && node.name) offerNames.push(node.name);
  });
  assert.ok(offerNames.includes('30-Minute Design Call'), 'design-service missing offer 30-Minute Design Call');
  const prices = [];
  walk(designService, (node) => {
    if (node.price) prices.push(String(node.price));
  });
  assert.ok(prices.includes('150'));
  const designFaq = findByType(design, 'FAQPage')[0];
  assert.ok(designFaq, 'design-service page is missing FAQPage JSON-LD');
  assert.equal(designFaq.mainEntity.length, 6);
  assert.equal(designFaq.mainEntity[0].name, 'What do I get from a Design Call?');
  assert.equal(findByType(design, 'AggregateRating').length, 0);

  const about = parseJsonLd(read('about/index.html'), 'about');
  assert.ok(findByType(about, 'AboutPage').length >= 1);
  const people = findByType(about, 'Person').map((person) => person.name);
  assert.ok(people.includes('Matt Montgomery'));
  assert.ok(people.includes('Greg Montgomery'));
  assert.ok(people.includes('Brad Montgomery'));
  const brad = findByType(about, 'Person').find((person) => person.name === 'Brad Montgomery');
  assert.equal(brad.image, 'https://tymhomes.com/images/Brad.webp');
  assert.equal(/part of the Tym team/i.test(JSON.stringify(brad)), false);
  const aboutRaw = jsonLdBlocks(read('about/index.html')).join('\n');
  FORBIDDEN.forEach((pattern) => assert.equal(pattern.test(aboutRaw), false));
  const aboutOrg = findByType(about, 'Organization')[0];
  SAME_AS.forEach((url) => assert.ok((aboutOrg.sameAs || []).includes(url), `about missing sameAs ${url}`));
  const aboutHtml = read('about/index.html');
  assert.match(aboutHtml, /<nav class="about-social" aria-label="Tym on social media">/);
  SAME_AS.filter((url) => !url.includes('skool.com')).forEach((url) => {
    assert.match(aboutHtml, new RegExp(`href="${url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*aria-label="Tym on `));
  });

  const club = parseJsonLd(read('club/index.html'), 'club');
  const clubPage = findByType(club, 'WebPage')[0];
  assert.equal(clubPage.url, 'https://tymhomes.com/club/');
  assert.equal(clubPage.sameAs, 'https://www.skool.com/smarthomeclub/about');
  const clubRaw = JSON.stringify(clubPage);
  assert.match(clubRaw, /https:\/\/www\.skool\.com\/smarthomeclub\/about/);
  assert.match(clubRaw, /"price":"0"/);

  const learn = parseJsonLd(read('learn/index.html'), 'learn');
  assert.ok(findByType(learn, 'CollectionPage').length >= 1);
  const learnRaw = JSON.stringify(learn);
  assert.match(learnRaw, /https:\/\/tymhomes\.com\/learn\/whats-next-for-tym\//);
  assert.match(learnRaw, /https:\/\/tymhomes\.com\/learn\/awol-ust-projector-cost\//);
  assert.match(learnRaw, /https:\/\/tymhomes\.com\/learn\/how-to-wire-a-home-theater\//);
  assert.match(learnRaw, /https:\/\/tymhomes\.com\/learn\/what-to-prewire-smart-home\//);
  assert.match(learnRaw, /https:\/\/tymhomes\.com\/what-is-audio-downmixing\//);
  assert.match(learnRaw, /https:\/\/tymhomes\.com\/home-theater-surround-sound\/dolby-atmos\//);
  assert.equal(/Coming soon/i.test(learnRaw), false);
  assert.equal(/microled-vs-projector/i.test(learnRaw), false);

  const guides = parseJsonLd(read('guides/index.html'), 'guides');
  assert.ok(findByType(guides, 'CollectionPage').length >= 1);
  const guidesRaw = JSON.stringify(guides);
  assert.equal(guidesRaw.includes('wire-your-smart-home'), false);
  assert.match(guidesRaw, /https:\/\/tymhomes\.com\/downloads\/home-theater-guide\.pdf/);
  assert.match(guidesRaw, /https:\/\/tymhomes\.com\/downloads\/prewire-quick-guide\.pdf/);
  const collection = findByType(guides, 'CollectionPage')[0];
  assert.equal(collection.mainEntity.numberOfItems, 2);

  const bundle = parseJsonLd(read('free-bundle/index.html'), 'free-bundle');
  const bundleRaw = JSON.stringify(bundle);
  assert.equal(bundleRaw.includes('wire-your-smart-home'), false);
  assert.match(bundleRaw, /https:\/\/tymhomes\.com\/downloads\/prewire-quick-guide\.pdf/);
});

test('Utah home theater installation page publishes LocalBusiness and FAQ schema', () => {
  const docs = parseJsonLd(read('utah/home-theater-installation/index.html'), 'utah-theater');
  const businesses = findByType(docs, 'HomeAndConstructionBusiness');
  assert.ok(businesses.length >= 1);
  assert.equal(businesses[0].telephone, '+1-801-783-1958');
  SAME_AS.forEach((url) => assert.ok((businesses[0].sameAs || []).includes(url), `utah theater missing sameAs ${url}`));
  const landscape = parseJsonLd(read('utah/landscape-speakers/index.html'), 'utah-landscape');
  const landscapeBusinesses = findByType(landscape, 'HomeAndConstructionBusiness');
  assert.ok(landscapeBusinesses.length >= 1);
  SAME_AS.forEach((url) => assert.ok((landscapeBusinesses[0].sameAs || []).includes(url), `utah landscape missing sameAs ${url}`));
  const faqs = findByType(docs, 'FAQPage');
  assert.ok(faqs.length >= 1);
  assert.match(read('sitemap.xml'), /https:\/\/tymhomes\.com\/utah\/home-theater-installation\//);
});

test('Utah hub page publishes LocalBusiness, FAQ, and breadcrumb schema', () => {
  const docs = parseJsonLd(read('utah/index.html'), 'utah-hub');
  const businesses = findByType(docs, 'LocalBusiness');
  assert.ok(businesses.length >= 1);
  assert.equal(businesses[0].telephone, '+1-801-783-1958');
  SAME_AS.forEach((url) => assert.ok((businesses[0].sameAs || []).includes(url), `utah hub missing sameAs ${url}`));
  assert.equal(businesses[0].address.streetAddress, undefined);
  const faqs = findByType(docs, 'FAQPage');
  assert.ok(faqs.length >= 1);
  const crumbs = findByType(docs, 'BreadcrumbList');
  assert.equal(crumbs[0].itemListElement[1].item, 'https://tymhomes.com/utah/');
  assert.match(read('sitemap.xml'), /https:\/\/tymhomes\.com\/utah\//);
});

test('layout tool is indexable and private dashboards stay disallowed', () => {
  assert.equal(read('robots.txt').includes('Disallow: /layout'), false);
  assert.equal(read('robots.txt').includes('/layout-beta'), false);
  assert.match(read('sitemap.xml'), /https:\/\/tymhomes\.com\/layout\//);
  assert.match(read('sitemap.xml'), /https:\/\/tymhomes\.com\/utah\/landscape-speakers\//);
  assert.equal(read('sitemap.xml').includes('/layout-beta'), false);
  const layout = read('layout/index.html');
  assert.match(layout, /rel="canonical" href="https:\/\/tymhomes\.com\/layout\/"/);
  assert.match(layout, /name="robots" content="index, follow"/);
  assert.equal(layout.includes('noindex'), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'layout-beta/index.html')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'layout/index.html')), true);
  assert.match(read('robots.txt'), /Disallow: \/funnels\//);
  assert.match(read('robots.txt'), /Disallow: \/funnels-m9k4x7\//);
  assert.match(read('robots.txt'), /Disallow: \/club-shop\//);
  assert.match(read('robots.txt'), /Disallow: \/content\//);
  assert.equal(read('sitemap.xml').includes('/funnels'), false);
  assert.equal(read('sitemap.xml').includes('funnels-m9k4x7'), false);
  assert.equal(read('sitemap.xml').includes('/club-shop'), false);
  assert.equal(read('sitemap.xml').includes('/content'), false);
  assert.match(read('funnels/index.html'), /noindex, nofollow/);
  assert.match(read('funnels-m9k4x7/index.html'), /noindex, nofollow/);
  assert.match(read('club-shop/index.html'), /noindex, nofollow/);
  assert.match(read('content/index.html'), /noindex, nofollow/);
  assert.equal(fs.existsSync(path.join(ROOT, 'funnels/index.html')), true);
  assert.equal(read('index.html').includes('/funnels/'), false);
  assert.equal(read('index.html').includes('/content/'), false);
});
