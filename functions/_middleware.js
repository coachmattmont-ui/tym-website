import { stampAssetVersion } from './_lib/asset-version.js';
import { applyContactEmail } from './_lib/contact-email.js';

export async function onRequest(context) {
  const url = new URL(context.request.url);
  if (url.hostname === 'www.tymhomes.com') {
    url.hostname = 'tymhomes.com';
    return Response.redirect(url.toString(), 301);
  }
  const response = await context.next();
  const type = response.headers.get('content-type') || '';
  if (!type.includes('text/html') || !response.body) return response;
  const sha = context.env && context.env.CF_PAGES_COMMIT_SHA;
  let html = applyContactEmail(await response.text());
  if (sha) html = stampAssetVersion(html, sha);
  const headers = new Headers(response.headers);
  headers.delete('content-length');
  return new Response(html, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}
