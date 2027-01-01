// Microsoft Clarity. Uses Clarity's default masking settings.
// Previews render the snippet too, but the browser does not load Clarity there.
const CLARITY_JS = String.raw`(function(c,l,a,r,i,t,y){
        var host = l.location.hostname.toLowerCase();
        if (host === "pages.dev" || host.endsWith(".pages.dev")) return;
        c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};
        t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;
        y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);
    })(window, document, "clarity", "script", "1021wwyxiqe");`;

const SNIPPET = '<!-- Microsoft Clarity -->' + '\n' +
  '<script id="tym-clarity" type="text/javascript">' + '\n    ' + CLARITY_JS + '\n' +
  '</' + 'script>' + '\n<!-- End Microsoft Clarity -->';

export function applyClarity(html, url) {
  if (typeof html !== 'string' || !html) return html;
  if (html.includes('id="tym-clarity"') || html.includes('clarity.ms/tag/1021wwyxiqe')) return html;
  const head = /<head(?:\s[^>]*)?>/i.exec(html);
  if (!head) return html;

  let pathname = url.pathname;
  try { pathname = decodeURIComponent(pathname); } catch {}
  pathname = pathname.toLowerCase().replace(/\/{2,}/g, '/');
  if (pathname === '/content' || pathname.startsWith('/content/') || pathname.startsWith('/funnels')) {
    return html;
  }

  const googleEnd = '<!-- End Google tag -->';
  const endIndex = html.indexOf(googleEnd);
  let pos;
  if (endIndex !== -1) {
    pos = endIndex + googleEnd.length;
  } else {
    pos = head.index + head[0].length;
    const charset = /^\s*<meta\s+charset=[^>]*>/i.exec(html.slice(pos));
    if (charset) pos += charset[0].length;
    const analytics = html.indexOf('<script id="tym-analytics"');
    if (analytics !== -1) {
      const close = html.indexOf('</' + 'script>', analytics);
      if (close !== -1) pos = close + ('</' + 'script>').length;
    }
  }
  return html.slice(0, pos) + '\n' + SNIPPET + html.slice(pos);
}
