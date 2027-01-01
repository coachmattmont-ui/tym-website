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
