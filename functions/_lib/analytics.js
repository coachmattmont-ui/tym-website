// Shared analytics bootstrap, also covering future pages and locked internal dashboards.
export function applyAnalytics(html, pathname = '') {
  if (typeof html !== 'string' || !html || html.includes('id="tym-analytics"')) return html;
  const head = /<head(?:\s[^>]*)?>/i.exec(html);
  if (!head) return html;
  let pos = head.index + head[0].length;
  const charset = /^\s*<meta\s+charset=[^>]*>/i.exec(html.slice(pos));
  if (charset) pos += charset[0].length;

  let tags = '\n<script id="tym-analytics" src="/assets/analytics.js"><\/script>';
  if (!html.includes('googletagmanager.com/gtag/js?id=G-C44FWQVXVS')) {
    const options = /^\/layout\/buy\/?$/.test(pathname) ? ", { send_page_view: false }" : '';
    tags += '\n<!-- Google tag (gtag.js) -->\n' +
      '<script async src="https://www.googletagmanager.com/gtag/js?id=G-C44FWQVXVS"><\/script>\n' +
      "<script>\n  window.dataLayer = window.dataLayer || [];\n  function gtag(){dataLayer.push(arguments);}\n  gtag('js', new Date());\n  gtag('config', 'G-C44FWQVXVS'" + options + ");\n<\/script>\n" +
      '<!-- End Google tag -->';
  }
  return html.slice(0, pos) + tags + html.slice(pos);
}
