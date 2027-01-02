import { stampAssetVersion } from './_lib/asset-version.js';
import { applyContactEmail } from './_lib/contact-email.js';
import { gateDashboardRequest } from './_lib/dashboard-gate.js';
import { applySiteFooter } from './_lib/site-footer.js';
import { applyAnalytics } from './_lib/analytics.js';
import { applyClarity } from './_lib/clarity.js';

const POST_ID_REDIRECTS = {
  '449': '/portfolio/',
  '2343': '/portfolio/',
  '6803': '/portfolio/',
  '9218': '/what-is-audio-downmixing/'
};

function canonicalHostRedirect(url) {
  if (url.hostname === 'www.tymhomes.com' || url.hostname === 'new.tymhomes.com') {
    const dest = new URL(url.toString());
    dest.protocol = 'https:';
    dest.hostname = 'tymhomes.com';
    return Response.redirect(dest.toString(), 301);
  }
  return null;
}

const RETIRED_CHECKLIST_PATHS = {
  '/downloads/prewire-quick-guide.pdf': '/downloads/smart-home-prewire-checklist.pdf',
  '/downloads/prewire-quick-guide-2027.pdf': '/downloads/smart-home-prewire-checklist.pdf',
  '/downloads/wire-your-smart-home.pdf': '/downloads/smart-home-prewire-checklist.pdf',
  '/wp-content/uploads/2018/01/TYM-Prewire-Quick-Guide-3-D.pdf': '/downloads/smart-home-prewire-checklist.pdf',
  '/free-bundle': '/learn/what-to-prewire-smart-home/',
  '/free-bundle/': '/learn/what-to-prewire-smart-home/'
};

function retiredChecklistRedirect(url) {
  const dest = RETIRED_CHECKLIST_PATHS[url.pathname];
  if (!dest) return null;
  const next = new URL(dest, url.origin);
  url.searchParams.forEach((value, key) => next.searchParams.append(key, value));
  return Response.redirect(next.toString(), 301);
}

function postIdRedirect(url) {
  if (url.pathname !== '/' && url.pathname !== '/index.html') return null;
  const id = url.searchParams.get('p');
  if (!id || !POST_ID_REDIRECTS[id]) return null;
  const dest = new URL(POST_ID_REDIRECTS[id], url.origin);
  url.searchParams.forEach((value, key) => {
    if (key !== 'p') dest.searchParams.append(key, value);
  });
  return Response.redirect(dest.toString(), 301);
}

export async function onRequest(context) {
  const url = new URL(context.request.url);
  const hostRedirect = canonicalHostRedirect(url);
  if (hostRedirect) return hostRedirect;
  const idRedirect = postIdRedirect(url);
  if (idRedirect) return idRedirect;
  const retired = retiredChecklistRedirect(url);
  if (retired) return retired;
  if (url.pathname === '/downloads/smart-home-prewire-checklist.pdf') {
    const assetHeaders = new Headers(context.request.headers);
    assetHeaders.delete('if-none-match');
    assetHeaders.delete('if-modified-since');
    const asset = await context.next(new Request(context.request, { headers: assetHeaders }));
    const headers = new Headers(asset.headers);
    headers.set('Link', '<https://tymhomes.com/learn/what-to-prewire-smart-home/>; rel="canonical"');
    return new Response(asset.body, {
      status: asset.status,
      statusText: asset.statusText,
      headers
    });
  }
  const gated = await gateDashboardRequest(
    context.request,
    context.env || {},
    () => context.next()
  );
  const type = gated.headers.get('content-type') || '';
  if (!type.includes('text/html') || !gated.body) return gated;
  const sha = context.env && context.env.CF_PAGES_COMMIT_SHA;
  let html = applyContactEmail(await gated.text());
  html = applySiteFooter(html);
  html = applyAnalytics(html, url.pathname);
  html = applyClarity(html, url);
  if (sha) html = stampAssetVersion(html, sha);
  const headers = new Headers(gated.headers);
  headers.delete('content-length');
  return new Response(html, {
    status: gated.status,
    statusText: gated.statusText,
    headers
  });
}
