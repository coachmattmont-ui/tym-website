import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { handleEvent, cleanHpVariant } from './events.js';
import { handleHome, resolveVariant } from './home.js';
import { layoutRedirect } from './layout-route.js';
import { createCheckoutSession } from './stripe.js';

function assetEnv(files, fail = new Set()) {
  return {
    ASSETS: {
      async fetch(request) {
        const path = new URL(request.url).pathname;
        if (fail.has(path)) throw new Error('missing ' + path);
        const body = files[path];
        if (!body) return new Response('no', { status: 404 });
        return new Response(body, { status: 200, headers: { 'content-type': 'text/html' } });
      }
    }
  };
}

test('query override beats the cookie and the split falls back to B', () => {
  const queried = resolveVariant(new Request('https://tymhomes.com/?hp=a', { headers: { cookie: 'tym_hp=b' } }));
  assert.equal(queried.variant, 'a');
  assert.equal(queried.setCookie, true);
  const kept = resolveVariant(new Request('https://tymhomes.com/', { headers: { cookie: 'other=1; tym_hp=b' } }), () => 0);
  assert.equal(kept.variant, 'b');
  assert.equal(kept.setCookie, false);
  assert.equal(resolveVariant(new Request('https://tymhomes.com/'), () => 0.1).variant, 'a');
  assert.equal(resolveVariant(new Request('https://tymhomes.com/'), () => 0.9).variant, 'b');
  assert.equal(resolveVariant(new Request('https://tymhomes.com/?hp=nope'), () => 0.9).variant, 'b');
});

test('homepage serves the variant, sets a private 90-day cookie, and falls back to B', async () => {
  const env = assetEnv({ '/index.html': '<h1>Plan your smart home</h1>', '/home-a.html': '<h1>60 seconds</h1>' });
  const b = await handleHome(new Request('https://tymhomes.com/?hp=b'), env);
  assert.equal(b.headers.get('cache-control'), 'private, no-store');
  assert.match(b.headers.get('set-cookie'), /tym_hp=b/);
  assert.match(b.headers.get('set-cookie'), /Max-Age=7776000/);
  assert.match(b.headers.get('set-cookie'), /Secure/);
  assert.match(await b.text(), /Plan your smart home/);
  const a = await handleHome(new Request('http://127.0.0.1/?hp=a'), env);
  assert.match(await a.text(), /60 seconds/);
  assert.equal(a.headers.get('set-cookie').includes('Secure'), false);
  const stuck = await handleHome(new Request('https://tymhomes.com/', { headers: { cookie: 'tym_hp=a' } }), env);
  assert.equal(stuck.headers.get('set-cookie'), null);
  assert.match(await stuck.text(), /60 seconds/);
  const broken = assetEnv(
    { '/index.html': '<h1>Plan your smart home</h1>' },
    new Set(['/home-a.html'])
  );
  const fell = await handleHome(new Request('https://tymhomes.com/?hp=a'), broken);
  assert.match(await fell.text(), /Plan your smart home/);
  assert.match(fell.headers.get('set-cookie'), /tym_hp=b/);
});

test('layout-beta 301s to the canonical tool and leaves /layout/ alone', () => {
  assert.equal(layoutRedirect(new Request('https://tymhomes.com/layout/?buy=1&rooms=kitchen')), null);
  assert.equal(layoutRedirect(new Request('https://tymhomes.com/layout/')), null);
  assert.equal(layoutRedirect(new Request('https://tymhomes.com/layout/buy/?rooms=2')), null);
  const moved = layoutRedirect(new Request('https://tymhomes.com/layout-beta/?buy=1&rooms=kitchen'));
  assert.equal(moved.status, 301);
  assert.equal(moved.headers.get('location'), 'https://tymhomes.com/layout/?buy=1&rooms=kitchen');
  const bare = layoutRedirect(new Request('https://tymhomes.com/layout-beta?token=magic-link'));
  assert.equal(bare.status, 301);
  assert.equal(bare.headers.get('location'), 'https://tymhomes.com/layout/?token=magic-link');
  const www = layoutRedirect(new Request('https://www.tymhomes.com/layout-beta/?checkout=success&session_id=cs_test_abc'));
  assert.equal(www.status, 301);
  assert.equal(www.headers.get('location'), 'https://www.tymhomes.com/layout/?checkout=success&session_id=cs_test_abc');
  const asset = layoutRedirect(new Request('https://tymhomes.com/layout-beta/quote-model.js'));
  assert.equal(asset.headers.get('location'), 'https://tymhomes.com/layout/quote-model.js');
});

test('events accept the four names and store without echoing secrets', async () => {
  assert.equal(cleanHpVariant('a'), 'a');
  assert.equal(cleanHpVariant('cost'), '');
  let posted = null;
  const res = await handleEvent(new Request('https://tymhomes.com/api/event', {
    method: 'POST',
    body: JSON.stringify({ name: 'hero_cta_click', variant: 'b', path: '/?hp=b', cost: 12 })
  }), {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-secret'
  }, {
    fetch: async (url, options) => {
      posted = { url: String(url), body: JSON.parse(options.body), auth: options.headers.authorization };
      return new Response(null, { status: 201 });
    }
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.stored, true);
  assert.equal(JSON.stringify(body).includes('service-role-secret'), false);
  assert.equal(posted.body.name, 'hero_cta_click');
  assert.equal(posted.body.variant, 'b');
  assert.equal(Object.hasOwn(posted.body, 'cost'), false);
  const skipped = await handleEvent(new Request('https://tymhomes.com/api/event', {
    method: 'POST',
    body: JSON.stringify({ name: 'instant_quote_completed', variant: 'a', path: '/quote-tool/' })
  }), {});
  assert.equal(skipped.status, 202);
  const bad = await handleEvent(new Request('https://tymhomes.com/api/event', {
    method: 'POST',
    body: JSON.stringify({ name: 'nope' })
  }), {});
  assert.equal(bad.status, 400);
  const viewed = await handleEvent(new Request('https://tymhomes.com/api/event', {
    method: 'POST',
    body: JSON.stringify({ name: 'demo_viewed', variant: 'b', path: '/layout/' })
  }), {});
  assert.equal(viewed.status, 202);
  const started = await handleEvent(new Request('https://tymhomes.com/api/event', {
    method: 'POST',
    body: JSON.stringify({ name: 'guide_started', variant: 'b', path: '/layout/guide/intro' })
  }), {});
  assert.equal(started.status, 202);
  const restarted = await handleEvent(new Request('https://tymhomes.com/api/event', {
    method: 'POST',
    body: JSON.stringify({ name: 'guide_restart', variant: 'b', path: '/layout/guide/intro' })
  }), {});
  assert.equal(restarted.status, 202);
  const pdf = await handleEvent(new Request('https://tymhomes.com/api/event', {
    method: 'POST',
    body: JSON.stringify({ name: 'pdf_download', variant: 'b', path: '/layout/' })
  }), {});
  assert.equal(pdf.status, 202);
});

test('checkout metadata carries the homepage variant only when it is a or b', async () => {
  let body = '';
  await createCheckoutSession({
    env: { STRIPE_SECRET_KEY: 'sk_test_123' },
    fetchImpl: async (_url, options) => {
      body = options.body;
      return new Response(JSON.stringify({ id: 'cs_test', url: 'https://checkout.stripe.com/c/pay/cs_test' }), { status: 200 });
    },
    priceCents: 2900,
    projectId: '22222222-2222-4222-8222-222222222222',
    userId: '11111111-1111-4111-8111-111111111111',
    origin: 'https://tymhomes.com',
    name: 'Plan',
    seed: { rooms: [], tier: '' },
    hpVariant: 'a'
  });
  assert.match(body, /metadata%5Bhp_variant%5D=a/);
  assert.equal(body.includes('dealer'), false);
});

test('both homepage files keep the approved homepage', () => {
  const b = fs.readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  const a = fs.readFileSync(new URL('../../home-a.html', import.meta.url), 'utf8');
  assert.equal(a, b);
  for (const html of [a, b]) {
    assert.match(html, /Know what to buy before you buy it\./);
    assert.match(html, /href="#working-on"/);
    assert.match(html, /Book a Design Call/);
    assert.match(html, /href="\/layout\/"/);
    assert.match(html, /href="\/design-service\/"/);
    assert.match(html, /<a class="path" href="\/theater\/">\s*<div class="ph"><img src="\/images\/theater-dedicated\.webp"/);
    assert.equal(html.includes('/theater-quote/'), false);
    assert.match(html, /href="\/learn\/what-to-prewire-smart-home\/"/);
    assert.match(html, /The \$29 Layout Tool is for smart home planning only/);
    assert.match(html, /The Montgomery brothers started Tym in 2009; today Matt and Greg lead the company/);
    assert.match(html, /since 2009/i);
    assert.match(html, /We install on select projects\./);
    assert.match(html, /Las Vegas, NV/);
    assert.equal(html.includes('4.1'), false);
    assert.equal(/stars across/i.test(html), false);
    assert.equal(/Google reviews/i.test(html), false);
    assert.equal(/aggregateRating/i.test(html), false);
    assert.match(html, /Aussie K Lighting/);
    assert.match(html, /The time savings was ridiculous! The time it would have taken me to do the research and lay it all out is too much\. I highly recommend the Tym team!/);
    assert.match(html, /images\/hero-house-dusk\.webp/);
    assert.match(html, /images\/learn\/prewire-2027\/living-room-shades\.jpg/);
    assert.match(html, /images\/DesigniPad\.webp/);
    assert.match(html, /images\/MattandGreg\.webp/);
    assert.match(html, /rel="preload"/);
    assert.match(html, /<title>Know What to Buy Before You Buy It \| SmartHome Brothers by TYM<\/title>/);
    assert.match(html, /rel="canonical" href="https:\/\/tymhomes.com\/"/);
    assert.equal(html.includes('noindex'), false);
    assert.equal(html.includes('Simple homepage mockup'), false);
    assert.equal(html.includes('MOCKUP'), false);
    assert.equal(html.includes('dealer cost'), false);
    assert.equal(/three brothers/i.test(html), false);
    assert.equal(/3 brothers/i.test(html), false);
    assert.equal(/15\+ years/i.test(html), false);
    assert.equal(/\bCAD\b/.test(html), false);
    assert.equal(/Josh\.ai[^<]{0,40}\$/.test(html), false);
    assert.equal(html.includes('href="#"'), false);
    assert.equal(html.includes('<br'), false);
    assert.equal(/<a [^>]*href="https:\/\/tymhomes\.com/.test(html), false);
    assert.equal(/class="[^"]*\bmk\b/.test(html), false);
    assert.equal(html.includes('mockup.css'), false);
    const offerButtons = [...html.matchAll(/<div class="act"><a class="btn[^"]*"[^>]*>([^<]+)<\/a><\/div>/g)].map((m) => m[1]);
    assert.deepEqual(offerButtons, ['Download the Guides', 'Build My Smart Home', 'Book a Design Call']);
    assert.match(html, /<span class="amt">Free<\/span>/);
    assert.match(html, /<span class="amt">\$29<\/span>/);
    assert.match(html, /<span class="amt">\$150<\/span>/);
    assert.match(html, /design@tymhomes\.com/);
    assert.match(html, /\(801\) 783-1958/);
    assert.equal(html.includes('hello' + '@tymhomes.com'), false);
    assert.equal(html.includes('__TYM_EMAIL__'), false);
    assert.match(html, /href="\/quote-tool\/"/);
    assert.match(html, /href="\/layout\/"/);
    assert.match(html, /href="\/packages\/aetherion-max\/"/);
    assert.match(html, /href="\/about\/"/);
    assert.match(html, /href="\/theater\/"/);
    assert.match(html, /href="\/smart-home\/"/);
    assert.match(html, /href="\/design-service\/">Work With Us</);
    assert.match(html, /href="\/learn\/">Learn</);
    assert.match(html, /href="\/club\/">Club</);
    assert.match(html, /href="\/club\/">Club<\/a><\/li>/);
    assert.equal(html.includes('href="/club/">Community'), false);
    assert.equal(html.includes('Design Help'), false);
    assert.equal(html.includes('/design-service/#pricing'), false);
    assert.match(html, /\/assets\/home-apple\.css\?v=/);
    assert.match(html, /\/assets\/homepage-apple\.css\?v=/);
    assert.equal(html.includes('/assets/home.css'), false);
    assert.equal(html.includes('/assets/site.css'), false);
    assert.equal(html.includes('/assets/redesign.css'), false);
    assert.match(html, /\/assets\/hp\.js\?v=/);
    assert.match(html, /G-C44FWQVXVS/);
    assert.match(html, /522485526738484/);
    assert.match(html, /phc_w45yKU5rbde8jBYEEWEVSGPVE7FvDPGHprpaikmesaAr/);
    assert.match(html, /<details>/);
    assert.match(html, /Utah Installations/);
    assert.match(html, /href="\/utah\/home-theater-installation\/">Utah Home Theater Install</);
    assert.match(html, /href="\/utah\/landscape-speakers\/">Utah Landscape Speakers</);
    assert.equal(html.includes('class="soon"'), false);
    assert.equal(html.includes('footer-note'), false);
    assert.equal(html.includes('Local Utah pages are coming'), false);
    assert.equal(html.includes('They stay out of the national top nav'), false);
  }
  const homeCss = fs.readFileSync(new URL('../../assets/homepage-apple.css', import.meta.url), 'utf8');
  assert.match(homeCss, /text-wrap:balance/);
  assert.match(homeCss, /overflow:hidden/);
  assert.equal(/bronze|gold|#C5A|#b08d|#d4af/i.test(homeCss), false);
  const tool = fs.readFileSync(new URL('../../layout/index.html', import.meta.url), 'utf8');
  assert.match(tool, /<title>Smart Home Layout &amp; Budget Tool \(\$29\) \| SmartHome Brothers by TYM<\/title>/);
  assert.match(tool, /rel="canonical" href="https:\/\/tymhomes.com\/layout\/"/);
  assert.equal(tool.includes('noindex'), false);
  assert.equal(tool.includes('Layout Tool — Beta'), false);
  assert.match(tool, /\/assets\/sale-demo\.css\?v=/);
  assert.match(tool, /\/assets\/sale-demo\.js\?v=/);
  assert.match(tool, /\/assets\/hp\.js\?v=/);
  const headers = fs.readFileSync(new URL('../../_headers', import.meta.url), 'utf8');
  assert.match(headers, /\/assets\/\*\.css[\s\S]*max-age=60/);
  assert.match(headers, /\/assets\/\*\.js[\s\S]*max-age=60/);
  const theater = fs.readFileSync(new URL('../../theater/index.html', import.meta.url), 'utf8');
  const smartHome = fs.readFileSync(new URL('../../smart-home/index.html', import.meta.url), 'utf8');
  assert.match(theater, /\/assets\/home-apple\.css\?v=/);
  assert.match(theater, /\/assets\/homepage-apple\.css\?v=/);
  assert.match(theater, /\/assets\/theater-hub-apple\.css\?v=/);
  assert.equal(theater.includes('/assets/service-apple.css'), false);
  assert.equal(theater.includes('/assets/home.css'), false);
  assert.equal(theater.includes('/assets/site.css'), false);
  assert.equal(theater.includes('/assets/redesign.css'), false);
  assert.equal(theater.includes('noindex'), false);
  assert.equal(/\bCAD\b/.test(theater), false);
  assert.match(theater, /G-C44FWQVXVS/);
  assert.match(theater, /522485526738484/);
  assert.match(theater, /phc_w45yKU5rbde8jBYEEWEVSGPVE7FvDPGHprpaikmesaAr/);
  assert.match(theater, /\/assets\/hp\.js\?v=/);
  assert.match(theater, /href="\/design-service\/">Work With Us</);
  assert.match(theater, /href="\/club\/">Club</);
  assert.equal(theater.includes('href="/club/">Community'), false);
  assert.equal(theater.includes('Design Help'), false);
  assert.equal(theater.includes('/design-service/#pricing'), false);
  assert.match(theater, /<title>Home Theater Design &amp; Equipment, Shipped Nationwide<\/title>/);
  assert.match(theater, /rel="canonical" href="https:\/\/tymhomes.com\/theater\/"/);
  assert.match(theater, /Pick the path that fits you\./);
  assert.match(theater, /Home Theater Design: Build a Great Theater Without Wasting Money on the Wrong Gear\./);
  assert.match(theater, /mailto:design@tymhomes\.com\?subject=Home%20Theater%20Equipment%20Pricing&amp;body=Here%27s%20the%20gear%20I%27m%20looking%20at%3A%0A%0ARoom%20size%3A%0AShip-to%20city%20and%20state%3A%0A/);
  assert.match(theater, /href="\/learn\/how-to-wire-a-home-theater\/"/);
  assert.match(theater, /href="\/utah\/home-theater-installation\/"/);
  assert.match(theater, /images\/theater-hero\.webp/);
  assert.match(theater, /images\/theater-dedicated\.webp/);
  assert.match(theater, /images\/theater-wiring-diagram\.jpg/);
  assert.equal(theater.includes('href="/theater-quote/"'), false);
  assert.equal(theater.includes('href="https://tymhomes.com/theater-quote/"'), false);
  assert.equal(/4\.\d\s*(Google|stars|rating)/i.test(theater), false);
  assert.match(theater, /Smart home &amp; theater design, Utah-based, delivered nationwide\./);
  assert.match(theater, /Utah Installations/);
  assert.match(theater, /href="\/utah\/landscape-speakers\/">Utah Landscape Speakers</);
  assert.match(smartHome, /\/assets\/home-apple\.css\?v=/);
  assert.match(smartHome, /\/assets\/homepage-apple\.css\?v=/);
  assert.match(smartHome, /\/assets\/theater-hub-apple\.css\?v=/);
  assert.match(smartHome, /\/assets\/smarthome-hub-apple\.css\?v=/);
  assert.match(smartHome, /\/assets\/site-footer\.css/);
  assert.equal(smartHome.includes('/assets/service-apple.css'), false);
  assert.equal(smartHome.includes('/assets/home.css'), false);
  assert.equal(smartHome.includes('/assets/site.css'), false);
  assert.equal(smartHome.includes('/assets/redesign.css'), false);
  assert.equal(smartHome.includes('noindex'), false);
  assert.equal(/\bCAD\b/.test(smartHome), false);
  assert.match(smartHome, /G-C44FWQVXVS/);
  assert.match(smartHome, /522485526738484/);
  assert.match(smartHome, /phc_w45yKU5rbde8jBYEEWEVSGPVE7FvDPGHprpaikmesaAr/);
  assert.match(smartHome, /\/assets\/hp\.js\?v=/);
  assert.match(smartHome, /href="\/design-service\/">Work With Us</);
  assert.match(smartHome, /href="\/club\/">Club</);
  assert.equal(smartHome.includes('href="/club/">Community'), false);
  assert.equal(smartHome.includes('Design Help'), false);
  assert.equal(smartHome.includes('/design-service/#pricing'), false);
  assert.match(smartHome, /<title>Smart Home Design, Planning, and Equipment \| Tym<\/title>/);
  assert.match(smartHome, /rel="canonical" href="https:\/\/tymhomes.com\/smart-home\/"/);
  assert.match(smartHome, /Build Your Smart Home Around the Way You&nbsp;Live\./);
  assert.match(smartHome, /Pick the path that fits you\./);
  assert.match(smartHome, /mailto:design@tymhomes\.com\?subject=Smart%20Home%20Equipment%20Pricing&amp;body=Here%27s%20the%20gear%20I%27m%20looking%20at%3A%0A%0ARooms%3A%0AShip-to%20city%20and%20state%3A%0A/);
  assert.match(smartHome, /images\/bocaraton\.webp/);
  assert.match(smartHome, /images\/learn\/prewire-2027\/living-room-shades\.jpg/);
  assert.match(smartHome, /The Layout Tool is <b>\$29<\/b>/);
  assert.match(smartHome, /The 30-Minute Design Call is <b>\$150<\/b>/);
  assert.equal(smartHome.includes('Private Consulting'), false);
  assert.equal(smartHome.includes('<form'), false);
  assert.equal(/4\.\d\s*(Google|stars|rating)/i.test(smartHome), false);
  assert.equal(/aggregateRating/i.test(smartHome), false);
  assert.match(smartHome, /Smart home &amp; theater design, Utah-based, delivered nationwide\./);
  assert.match(smartHome, /Utah Installations/);
  assert.match(smartHome, /href="\/utah\/landscape-speakers\/">Utah Landscape Speakers</);
  assert.equal(/Josh\.ai[^<]{0,40}\$/.test(smartHome), false);
  const workWithUs = fs.readFileSync(new URL('../../design-service/index.html', import.meta.url), 'utf8');
  assert.match(workWithUs, /<title>Book a Design Call: Smart Home &amp; Home Theater Help \| Tym<\/title>/);
  assert.match(workWithUs, /rel="canonical" href="https:\/\/tymhomes.com\/design-service\/"/);
  assert.match(workWithUs, /id="pricing"/);
  assert.match(workWithUs, /\/assets\/home-apple\.css\?v=/);
  assert.match(workWithUs, /\/assets\/homepage-apple\.css\?v=/);
  assert.match(workWithUs, /\/assets\/theater-hub-apple\.css\?v=/);
  assert.match(workWithUs, /\/assets\/design-service-apple\.css\?v=/);
  assert.match(workWithUs, /\/assets\/site-footer\.css/);
  assert.match(workWithUs, /Utah Installations/);
  assert.match(workWithUs, /href="\/utah\/landscape-speakers\/">Utah Landscape Speakers</);
  assert.equal(workWithUs.includes('/assets/service-apple.css'), false);
  assert.equal(workWithUs.includes('/assets/home.css'), false);
  assert.equal(workWithUs.includes('/assets/site.css'), false);
  assert.equal(workWithUs.includes('/assets/redesign.css'), false);
  assert.equal(workWithUs.includes('noindex'), false);
  assert.equal(/\bCAD\b/.test(workWithUs), false);
  assert.equal(/Josh\.ai[^<]{0,40}\$/.test(workWithUs), false);
  assert.match(workWithUs, /images\/bocaraton\.webp/);
  assert.match(workWithUs, /images\/MattandGreg\.webp/);
  assert.match(workWithUs, /Before You Spend/);
  assert.match(workWithUs, /Here’s What You Get\./);
  assert.match(workWithUs, /\$10,000/);
  assert.match(workWithUs, /href="\/design-service\/" aria-current="page">Work With Us</);
  assert.match(workWithUs, /href="\/design-service\/">Work With Us</);
  const calendly = [...workWithUs.matchAll(/href="(https:\/\/calendly\.com\/[^"]+)"([^>]*)>/g)];
  assert.equal(calendly.length, 6);
  for (const match of calendly) {
    assert.equal(match[1], 'https://calendly.com/smartdesigns/design-service-call');
    assert.match(match[2], /target="_blank"/);
    assert.match(match[2], /rel="noopener"/);
  }
  assert.equal(/4\.\d\s*(Google|stars|rating)/i.test(workWithUs), false);
  assert.equal(/aggregateRating/i.test(workWithUs), false);
  assert.match(workWithUs, /G-C44FWQVXVS/);
  assert.match(workWithUs, /522485526738484/);
  assert.match(workWithUs, /phc_w45yKU5rbde8jBYEEWEVSGPVE7FvDPGHprpaikmesaAr/);
  assert.match(workWithUs, /\/assets\/hp\.js\?v=/);
  assert.match(workWithUs, /\/assets\/chrome-apple\.js\?v=/);
  const club = fs.readFileSync(new URL('../../club/index.html', import.meta.url), 'utf8');
  assert.match(club, /<title>Smart Home Club: Join Free on Skool \| SmartHome Brothers by TYM<\/title>/);
  assert.match(club, /Join the Smart Home Club for free\. Weekly live Q&amp;A, regular tech updates from Greg and Matt, and other homeowners to talk projects with\./);
  assert.match(club, /rel="canonical" href="https:\/\/tymhomes.com\/club\/"/);
  assert.match(club, /rel="icon" href="\/favicon\.ico"/);
  assert.match(club, /property="og:url" content="https:\/\/tymhomes.com\/club\/"/);
  assert.match(club, /name="twitter:card" content="summary_large_image"/);
  assert.match(club, /\/assets\/home-apple\.css\?v=/);
  assert.match(club, /\/assets\/club-apple\.css\?v=/);
  assert.equal(club.includes('/assets/home.css'), false);
  assert.equal(club.includes('/assets/site.css'), false);
  assert.equal(club.includes('/assets/redesign.css'), false);
  assert.match(club, /href="\/club\/" aria-current="page">Club</);
  assert.match(club, /Join the Smart Home Club for free\./);
  assert.match(club, /https:\/\/www\.skool\.com\/smarthomeclub\/about/);
  assert.match(club, /images\/MattandGreg\.webp/);
  assert.match(club, /Weekly live Q&amp;A/);
  assert.match(club, /https:\/\/www\.tiktok\.com\/@smarthomebrothers/);
  assert.match(club, /@smarthomebrothers/);
  assert.equal(club.includes('@smarthomebrotherss'), false);
  assert.equal(club.includes('tiktok.com/@smarthomebrotherss'), false);
  assert.match(club, /G-C44FWQVXVS/);
  assert.match(club, /522485526738484/);
  assert.match(club, /phc_w45yKU5rbde8jBYEEWEVSGPVE7FvDPGHprpaikmesaAr/);
  assert.equal(/\bCAD\b/.test(club), false);
  assert.equal(/15\+ years/i.test(club), false);
  assert.equal(/3 brothers/i.test(club), false);
  const guides = fs.readFileSync(new URL('../../guides/index.html', import.meta.url), 'utf8');
  assert.match(guides, /<title>Free Smart Home and Theater Guides \| Tym<\/title>/);
  assert.match(guides, /rel="canonical" href="https:\/\/tymhomes.com\/guides\/"/);
  assert.match(guides, /rel="icon" href="\/favicon\.ico"/);
  assert.match(guides, /property="og:url" content="https:\/\/tymhomes.com\/guides\/"/);
  assert.match(guides, /name="twitter:card" content="summary_large_image"/);
  assert.match(guides, /\/assets\/home-apple\.css\?v=/);
  assert.match(guides, /\/assets\/guides-apple\.css\?v=/);
  assert.equal(guides.includes('/assets/home.css'), false);
  assert.equal(guides.includes('/assets/site.css'), false);
  assert.equal(guides.includes('/assets/redesign.css'), false);
  assert.match(guides, /Free smart home and theater guides\./);
  assert.match(guides, /Found us from an older post or video\? Every guide is right here — free to download, no email needed\./);
  assert.equal(guides.includes('How To Prewire Your Smart Home'), false);
  assert.equal(guides.includes('wire-your-smart-home'), false);
  assert.match(guides, /Home Theater Pro Tips/);
  assert.match(guides, /Smart Home Prewire Checklist/);
  assert.match(guides, /href="\/downloads\/home-theater-guide\.pdf" download/);
  assert.match(guides, /href="\/downloads\/smart-home-prewire-checklist\.pdf" download/);
  assert.equal(guides.includes('prewire-quick-guide.pdf'), false);
  assert.equal((guides.match(/class="guide-card"/g) || []).length, 2);
  assert.match(guides, /Join the Free Club ›/);
  assert.match(guides, /Try the Free Quote Tool ›/);
  assert.equal(guides.includes('Want them emailed to you?'), false);
  assert.equal(guides.includes('Ready to plan your theater or media room?'), false);
  assert.equal(guides.includes('KIT_FORM_ID'), false);
  assert.match(guides, /href="\/theater\/">Theaters</);
  assert.match(guides, /href="\/smart-home\/">Smart Home</);
  assert.match(guides, /href="\/design-service\/">Work With Us</);
  assert.match(guides, /href="\/learn\/">Learn</);
  assert.match(guides, /href="\/club\/">Club</);
  assert.match(guides, /design@tymhomes\.com/);
  assert.match(guides, /\(801\) 783-1958/);
  assert.match(guides, /G-C44FWQVXVS/);
  assert.match(guides, /522485526738484/);
  assert.match(guides, /phc_w45yKU5rbde8jBYEEWEVSGPVE7FvDPGHprpaikmesaAr/);
  assert.match(guides, /\/assets\/hp\.js\?v=/);
  assert.match(guides, /\/assets\/chrome-apple\.js\?v=/);
  const guidesCss = fs.readFileSync(new URL('../../assets/guides-apple.css', import.meta.url), 'utf8');
  assert.match(guidesCss, /\.guide-cta\{[^}]*margin-top:auto/);
  assert.match(guidesCss, /\.guide-desc\{[^}]*margin-bottom:24px/);
  assert.match(guidesCss, /\.guides-grid\{display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(guidesCss, /@media \(max-width:834px\)/);
  const navCss = fs.readFileSync(new URL('../../assets/home-apple.css', import.meta.url), 'utf8');
  const chromeCss = fs.readFileSync(new URL('../../assets/chrome-apple.css', import.meta.url), 'utf8');
  assert.match(navCss, /\.nav-menu\{[^}]*gap:32px[^}]*white-space:nowrap/);
  assert.match(chromeCss, /header\.nav \.nav-menu\{[^}]*gap:32px[^}]*white-space:nowrap/);
  const layoutPage = fs.readFileSync(new URL('../../layout/index.html', import.meta.url), 'utf8');
  assert.match(layoutPage, /href="\/club\/">Club</);
  assert.match(layoutPage, /Utah Installations/);
  const about = fs.readFileSync(new URL('../../about/index.html', import.meta.url), 'utf8');
  assert.match(about, /<title>About Tym: Award-Winning Home Theaters and Smart Homes \| Tym<\/title>/);
  assert.match(about, /rel="canonical" href="https:\/\/tymhomes.com\/about\/"/);
  assert.match(about, /rel="icon" href="\/favicon\.ico"/);
  assert.match(about, /property="og:url" content="https:\/\/tymhomes.com\/about\/"/);
  assert.match(about, /property="og:image" content="https:\/\/tymhomes.com\/images\/MattandGreg\.webp"/);
  assert.match(about, /name="twitter:card" content="summary_large_image"/);
  assert.match(about, /\/assets\/home-apple\.css\?v=/);
  assert.match(about, /\/assets\/about-apple\.css\?v=/);
  assert.equal(about.includes('/assets/home.css'), false);
  assert.equal(about.includes('/assets/site.css'), false);
  assert.equal(about.includes('/assets/redesign.css'), false);
  assert.match(about, /About Tym · Since 2009/);
  assert.match(about, /Award-winning home theaters and smart homes since 2009\./);
  assert.match(about, /images\/MattandGreg\.webp/);
  assert.match(about, /alt="Matt and Greg Montgomery with boxes of outdoor speakers"/);
  assert.match(about, /A family business built on honest advice\./);
  assert.match(about, /over 1,000 systems/);
  assert.match(about, /SmartHome Brothers on YouTube/);
  assert.match(about, /Honest advice that people came to trust\./);
  assert.match(about, /Projects that won national awards\./);
  assert.match(about, /Meet the Tym team\./);
  assert.match(about, /src="\/images\/Matt\.webp"/);
  assert.match(about, /src="\/images\/Greg\.webp"/);
  assert.match(about, /src="\/images\/Brad\.webp"/);
  assert.match(about, /src="\/images\/portfolio\/starlight-theatre\.webp"/);
  assert.match(about, /src="\/images\/portfolio\/cta-purple-led-theater\.webp"/);
  assert.equal(/src="\/images\/Matt\.webp"[^>]*loading="lazy"/.test(about), false);
  assert.equal(/src="\/images\/Greg\.webp"[^>]*loading="lazy"/.test(about), false);
  assert.match(about, /In memory of our brother Scott, who helped start Tym\./);
  assert.match(about, /Let’s plan your project together\./);
  assert.match(about, /Book a Design Call/);
  assert.match(about, /Start Now ›/);
  assert.match(about, /Join Today ›/);
  assert.match(about, /Try Our Free Tool ›/);
  assert.match(about, /Nationwide Designs and Utah Installs/);
  assert.match(about, /Lines we carry/);
  assert.match(about, /Paradigm/);
  assert.match(about, /TruAudio/);
  assert.match(about, /href="\/design-service\/"/);
  assert.match(about, /href="\/club\/"/);
  assert.match(about, /href="\/quote-tool\/"/);
  assert.match(about, /href="\/theater\/">Theaters</);
  assert.match(about, /href="\/smart-home\/">Smart Home</);
  assert.match(about, /href="\/design-service\/">Work With Us</);
  assert.match(about, /href="\/learn\/">Learn</);
  assert.match(about, /href="\/club\/">Club</);
  assert.match(about, /design@tymhomes\.com/);
  assert.match(about, /\(801\) 783-1958/);
  assert.match(about, /G-C44FWQVXVS/);
  assert.match(about, /522485526738484/);
  assert.match(about, /phc_w45yKU5rbde8jBYEEWEVSGPVE7FvDPGHprpaikmesaAr/);
  assert.match(about, /\/assets\/hp\.js\?v=/);
  assert.match(about, /\/assets\/chrome-apple\.js\?v=/);
  assert.equal(about.includes('As seen in'), false);
  assert.equal(about.includes('From trucks and ladders'), false);
  assert.equal(about.includes('Since 2009, in seven chapters'), false);
  assert.equal(about.includes('By the numbers'), false);
  assert.equal(about.includes('200+'), false);
  assert.equal(about.includes('Honest advice first'), false);
  assert.equal(about.includes('Design before the walls go up'), false);
  assert.equal(about.includes('Built for how you actually live'), false);
  assert.equal(about.includes('Pick the step that fits your project.'), false);
  assert.equal(about.includes('See Work With Us ›'), false);
  assert.equal(about.includes('Join the Free Club ›'), false);
  assert.equal(about.includes('Try the Free Quote Tool ›'), false);
  assert.equal(about.includes('Certified Paradigm Dealer'), false);
  assert.equal(/part of the Tym team/i.test(about), false);
  assert.match(about, /Brad Montgomery/);
  assert.doesNotMatch(about, /CEDIA/);
  const aboutMain = about.slice(about.indexOf('<main>'), about.indexOf('</main>'));
  assert.doesNotMatch(aboutMain, /<br\b|HikVision|AggregateRating/i);
  assert.equal(about.includes('Start with your floor plan'), false);
  assert.equal(/\bCAD\b/.test(about), false);
  assert.equal(/15\+ years/i.test(about), false);
  assert.equal(/3 brothers/i.test(about), false);
  const aboutCss = fs.readFileSync(new URL('../../assets/about-apple.css', import.meta.url), 'utf8');
  assert.match(aboutCss, /\.about-hero-photo img\{[^}]*aspect-ratio:5\/4[^}]*object-position:50% 22%/);
  assert.match(aboutCss, /\.believe-grid,\.start-grid\{display:grid;grid-template-columns:repeat\(3,1fr\)/);
  assert.match(aboutCss, /\.team-card\{[^}]*grid-template-columns:180px 1fr/);
  assert.match(aboutCss, /\.team-photo\{[^}]*overflow:hidden/);
  assert.match(aboutCss, /text-wrap:balance/);
  assert.match(aboutCss, /\.btn-primary\{/);
  assert.match(aboutCss, /\.about-lines \.brand-row/);
});

test('old instant-quote URLs redirect permanently to /quote-tool/ without a destination query', () => {
  const rules = fs.readFileSync(new URL('../../_redirects', import.meta.url), 'utf8')
    .split('\n')
    .filter((line) => line.trim() && !line.trim().startsWith('#'))
    .map((line) => line.trim().split(/\s+/));
  const bySource = new Map(rules.map((parts) => [parts[0], parts]));
  for (const source of ['/qualify', '/qualify/', '/qualify/*']) {
    const parts = bySource.get(source);
    assert.ok(parts, source);
    assert.equal(parts[1], '/quote-tool/');
    assert.equal(parts[2], '301');
    assert.equal(parts[1].includes('?'), false);
  }
  const quote = fs.readFileSync(new URL('../../quote-tool/index.html', import.meta.url), 'utf8');
  assert.match(quote, /KIT_FORM_ID = '10094626'/);
  assert.match(quote, /G-C44FWQVXVS/);
  assert.equal(quote.includes('href="/qualify/"'), false);
});

test('retired deep pages redirect permanently to their parent service pages', () => {
  const rules = fs.readFileSync(new URL('../../_redirects', import.meta.url), 'utf8')
    .split('\n')
    .filter((line) => line.trim() && !line.trim().startsWith('#'))
    .map((line) => line.trim().split(/\s+/));
  const bySource = new Map(rules.map((parts) => [parts[0], parts]));
  const expected = {
    '/smart-home/josh-ai/': '/smart-home/',
    '/smart-home/josh-ai': '/smart-home/',
    '/design-service/consult/': '/design-service/',
    '/design-service/consult': '/design-service/',
    '/design-service/panelized-lighting/': '/design-service/',
    '/design-service/panelized-lighting': '/design-service/'
  };
  for (const [source, dest] of Object.entries(expected)) {
    const parts = bySource.get(source);
    assert.ok(parts, source);
    assert.equal(parts[1], dest);
    assert.equal(parts[2], '301');
  }
  for (const rel of [
    '../../smart-home/josh-ai/index.html',
    '../../design-service/consult/index.html',
    '../../design-service/panelized-lighting/index.html'
  ]) {
    assert.equal(fs.existsSync(new URL(rel, import.meta.url)), false, rel);
  }
  const sitemap = fs.readFileSync(new URL('../../sitemap.xml', import.meta.url), 'utf8');
  assert.equal(sitemap.includes('/smart-home/josh-ai'), false);
  assert.equal(sitemap.includes('/design-service/consult'), false);
  assert.equal(sitemap.includes('/design-service/panelized-lighting'), false);
});

test('restored Dolby Atmos page is indexable and the held Atmos URLs 301 to it', () => {
  const page = fs.readFileSync(new URL('../../home-theater-surround-sound/dolby-atmos/index.html', import.meta.url), 'utf8');
  assert.match(page, /<title>Dolby Atmos Speaker Placement: 5\.1\.2, 5\.1\.4 &amp; 5\.2\.4 \| Tym<\/title>/);
  assert.match(page, /Where to put every speaker for 5\.1\.2, 5\.1\.4 and 5\.2\.4 Dolby Atmos, with placement diagrams for small media rooms and dedicated theaters\./);
  assert.match(page, /rel="canonical" href="https:\/\/tymhomes\.com\/home-theater-surround-sound\/dolby-atmos\/"/);
  assert.match(page, /name="robots" content="index, follow"/);
  assert.equal(page.includes('noindex'), false);
  assert.match(page, /Dolby Atmos speaker placement: 5\.1\.2, 5\.1\.4 and 5\.2\.4/);
  assert.match(page, /For 5\.1\.2, put two overhead speakers above the seats/);
  assert.match(page, /Book a Design Call - \$150/);
  assert.match(page, /href="\/design-service\/">Book a Design Call - \$150</);
  assert.equal(page.includes('https://calendly.com/smartdesigns/design-service-call'), false);
  assert.match(page, /href="\/guides\/">Download our free guides</);
  assert.equal(page.includes('Planning speakers after the drywall is up'), false);
  assert.equal(page.includes('Notes for Matt'), false);
  assert.equal(page.includes('youtube.com/watch'), false);
  assert.match(page, /\/assets\/home-apple\.css\?v=/);
  assert.match(page, /\/assets\/chrome-apple\.css\?v=/);
  assert.match(page, /G-C44FWQVXVS/);

  const sitemap = fs.readFileSync(new URL('../../sitemap.xml', import.meta.url), 'utf8');
  assert.match(sitemap, /https:\/\/tymhomes\.com\/home-theater-surround-sound\/dolby-atmos\//);

  const raw = fs.readFileSync(new URL('../../_redirects', import.meta.url), 'utf8');
  const rules = raw
    .split('\n')
    .filter((line) => line.trim() && !line.trim().startsWith('#'))
    .map((line) => line.trim().split(/\s+/));
  const bySource = new Map(rules.map((parts) => [parts[0], parts]));
  const dest = '/home-theater-surround-sound/dolby-atmos/';
  const sources = [
    '/dolby-atmos-for-home-theaters/',
    '/dolby-atmos-for-home-theaters',
    '/project_tag/dolby-atmos/',
    '/project_tag/dolby-atmos',
    '/podcast-003-dolby-atmos/',
    '/podcast-003-dolby-atmos',
    '/surround-sound/dolby-atmos/',
    '/surround-sound/dolby-atmos'
  ];
  for (const source of sources) {
    const parts = bySource.get(source);
    assert.ok(parts, source);
    assert.equal(parts[1], dest);
    assert.equal(parts[2], '301');
  }
  assert.equal(bySource.has('/home-theater-surround-sound/dolby-atmos/'), false);
  assert.equal(bySource.has('/home-theater-surround-sound/dolby-atmos'), false);

  const firstSplat = rules.findIndex((parts) => parts[0].includes('*') || parts[0].includes(':'));
  assert.ok(firstSplat > 0);
  for (const source of sources) {
    const index = rules.findIndex((parts) => parts[0] === source);
    assert.ok(index >= 0 && index < firstSplat, `${source} must stay in the static section`);
  }
});

test('old theater-form URLs redirect permanently to /theater-quote/ without a destination query', () => {
  const rules = fs.readFileSync(new URL('../../_redirects', import.meta.url), 'utf8')
    .split('\n')
    .filter((line) => line.trim() && !line.trim().startsWith('#'))
    .map((line) => line.trim().split(/\s+/));
  const bySource = new Map(rules.map((parts) => [parts[0], parts]));
  for (const source of ['/qualify-theater', '/qualify-theater/', '/qualify-theater/*']) {
    const parts = bySource.get(source);
    assert.ok(parts, source);
    assert.equal(parts[1], '/theater-quote/');
    assert.equal(parts[2], '301');
    assert.equal(parts[1].includes('?'), false);
  }
  assert.equal(bySource.get('/qualify')[1], '/quote-tool/');
  const page = fs.readFileSync(new URL('../../theater-quote/index.html', import.meta.url), 'utf8');
  assert.match(page, /KIT_FORM_QUALIFIED = '9802203'/);
  assert.match(page, /KIT_FORM_WARMUP    = '9802227'/);
  assert.match(page, /NOT_A_FIT_URL      = '\/not-a-fit\/'/);
  assert.match(page, /utm_source=qualifier/);
  assert.match(page, /G-C44FWQVXVS/);
  assert.match(page, /522485526738484/);
  assert.match(page, /us\.i\.posthog\.com/);
  assert.equal(page.includes('/qualify-theater'), false);
});

test('quote tool Design Service A/B events are accepted and the arm stays in the path', async () => {
  for (const [name, arm] of [['ds_card_view', 'call'], ['ds_cta_click', 'offer']]) {
    let posted = null;
    const res = await handleEvent(new Request('https://tymhomes.com/api/event', {
      method: 'POST',
      body: JSON.stringify({ name, variant: 'a', path: '/quote-tool/?ds=' + arm })
    }), { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' }, {
      fetch: async (url, options) => { posted = JSON.parse(options.body); return new Response(null, { status: 201 }); }
    });
    assert.equal(res.status, 200);
    assert.deepEqual(posted, { name, variant: 'a', path: '/quote-tool/?ds=' + arm });
  }
});
