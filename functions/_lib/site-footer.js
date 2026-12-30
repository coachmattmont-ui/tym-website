// Canonical public footer. Pages middleware injects this so future edits happen here.
export const SITE_FOOTER_CSS = '/assets/site-footer.css';

const FOOTER_RE = /<footer class="(?:footer|tym-footer)">[\s\S]*?<\/footer>/;
const CSS_RE = /\/assets\/site-footer\.css(?:\?v=[^"'\\\s>]*)?/;

export function siteFooterHtml({ trackHp = false } = {}) {
  const hp = trackHp ? ' data-hp="secondary"' : '';
  return `<footer class="footer">
  <div class="wrap">
    <div class="footer-grid">
      <div class="footer-brand">
        <a href="/" class="footer-logo"><img src="/assets/smarthome-brothers-logo.svg" alt="SmartHome Brothers by TYM" width="156" height="44"></a>
        <p class="tagline">Smart home &amp; theater design, Utah-based, delivered nationwide.</p>
        <div class="contact">
          <a href="mailto:design@tymhomes.com">design@tymhomes.com</a>
          <a href="tel:+18017831958">(801) 783-1958</a>
        </div>
        <a href="/quote-tool/" class="quote-btn"${hp}>Get My Instant Quote</a>
      </div>
      <div class="footer-col">
        <div class="footer-heading">Services</div>
        <ul>
          <li><a href="/quote-tool/">Instant Quote</a></li>
          <li><a href="/layout/">Layout Tool · $29</a></li>
          <li><a href="/packages/aetherion-max/">Theater Package</a></li>
          <li><a href="/theater/">Theater Design</a></li>
          <li><a href="/design-service/">Work With Us</a></li>
          <li><a href="/dealer/">For Dealers</a></li>
        </ul>
      </div>
      <div class="footer-col">
        <div class="footer-heading">Learn</div>
        <ul>
          <li><a href="/learn/">Learn</a></li>
          <li><a href="/guides/">Free Guides</a></li>
          <li><a href="/free-bundle/">Free Wiring Bundle</a></li>
          <li><a href="https://www.youtube.com/@SmartHomeBrothers" target="_blank" rel="noopener">YouTube</a></li>
          <li><a href="https://www.skool.com/smarthomeclub/about" target="_blank" rel="noopener">Smart Home Club</a></li>
        </ul>
      </div>
      <div class="footer-col">
        <div class="footer-heading">Company</div>
        <ul>
          <li><a href="/about/">About</a></li>
          <li><a href="/club/">Club</a></li>
          <li><a href="/faq/">FAQ</a></li>
        </ul>
      </div>
      <div class="footer-col">
        <div class="footer-heading"><a href="/utah/">Utah Installations</a></div>
        <ul>
          <li><a href="/utah/home-theater-installation/">Utah Home Theater Install</a></li>
          <li><a href="/utah/landscape-speakers/">Utah Landscape Speakers</a></li>
        </ul>
      </div>
    </div>
    <div class="footer-bottom">© 2026 Tym, LLC · SmartHome Brothers™</div>
  </div>
</footer>`;
}

export function extractSiteFooter(html) {
  if (typeof html !== 'string') return '';
  const match = html.match(FOOTER_RE);
  return match ? match[0] : '';
}

function footerTracksHp(footerHtml) {
  return /class="quote-btn"[^>]*data-hp="secondary"/.test(footerHtml);
}

function injectFooterCss(html) {
  if (CSS_RE.test(html)) return html;
  const link = `<link rel="stylesheet" href="${SITE_FOOTER_CSS}">`;
  if (/<\/head>/i.test(html)) return html.replace(/<\/head>/i, `${link}\n</head>`);
  return html;
}

export function applySiteFooter(html) {
  if (typeof html !== 'string' || !html) return html;
  const current = extractSiteFooter(html);
  if (!current) return html;
  const next = html.replace(FOOTER_RE, siteFooterHtml({ trackHp: footerTracksHp(current) }));
  return injectFooterCss(next);
}
