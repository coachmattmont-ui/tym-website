import { stampAssetVersion } from './_lib/asset-version.js';
import { applyContactEmail } from './_lib/contact-email.js';
import { gateDashboardRequest } from './_lib/dashboard-gate.js';
import { layoutRedirect } from './_lib/layout-route.js';

export async function onRequest(context) {
  const url = new URL(context.request.url);
  if (url.hostname === 'www.tymhomes.com') {
    url.hostname = 'tymhomes.com';
    return Response.redirect(url.toString(), 301);
  }
  const moved = layoutRedirect(context.request);
  if (moved) return moved;
  const gated = await gateDashboardRequest(
    context.request,
    context.env || {},
    () => context.next()
  );
  const type = gated.headers.get('content-type') || '';
  if (!type.includes('text/html') || !gated.body) return gated;
  const sha = context.env && context.env.CF_PAGES_COMMIT_SHA;
  let html = applyContactEmail(await gated.text());
  if (sha) html = stampAssetVersion(html, sha);
  const headers = new Headers(gated.headers);
  headers.delete('content-length');
  return new Response(html, {
    status: gated.status,
    statusText: gated.statusText,
    headers
  });
}
