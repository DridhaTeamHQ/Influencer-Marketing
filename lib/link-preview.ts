/**
 * Link-preview crawlers (Meta's ad reviewer, WhatsApp, Slack, ...) must not be redirected to a store.
 *
 * Meta resolves an ad's website URL with its own crawler. If that request ends on
 * play.google.com or apps.apple.com, Meta classifies the link as an "App URL" and rejects it
 * for every objective except App Installs. Branch links (e.g. *.app.link) avoid this by
 * answering crawlers with a normal 200 web page that carries Open Graph and App Links tags,
 * and only redirecting real visitors. These helpers do the same for our tracking links.
 */

const CRAWLER_PATTERN =
  /facebookexternalhit|facebot|facebookcatalog|meta-externalagent|meta-externalfetcher|bot|crawl|spider|slurp|preview|whatsapp|telegram|discord|embedly|skypeuripreview|curl|wget|python-requests|httpclient|headless|lighthouse/i;

/** True for link-preview and ad-review crawlers; real in-app browsers (Instagram, FBAN/FBAV) are not crawlers. */
export function isLinkCrawler(ua: string) {
  return !ua || CRAWLER_PATTERN.test(ua);
}

const APP_NAME = "DailyMattr";
const ANDROID_PACKAGE = "com.dailymattr";
const IOS_APP_STORE_ID = "6791996138";

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/**
 * A plain 200 HTML page for crawlers: no redirect, no meta refresh, no script,
 * so the final URL Meta sees is this tracking link itself (a website URL).
 */
export function crawlerLandingPage(options: { url: string; androidUrl: string; iosUrl: string }) {
  const title = `${APP_NAME} – Download the app`;
  const description = `Get ${APP_NAME} on Google Play or the App Store.`;
  const url = escapeHtml(options.url);

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(description)}">
<meta name="robots" content="noindex">
<link rel="canonical" href="${url}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${APP_NAME}">
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:description" content="${escapeHtml(description)}">
<meta property="og:url" content="${url}">
<meta property="al:android:package" content="${ANDROID_PACKAGE}">
<meta property="al:android:app_name" content="${APP_NAME}">
<meta property="al:ios:app_store_id" content="${IOS_APP_STORE_ID}">
<meta property="al:ios:app_name" content="${APP_NAME}">
<meta name="twitter:card" content="summary">
<meta name="twitter:title" content="${escapeHtml(title)}">
<meta name="twitter:description" content="${escapeHtml(description)}">
</head>
<body>
<h1>${APP_NAME}</h1>
<p>${escapeHtml(description)}</p>
<p><a href="${escapeHtml(options.androidUrl)}">Get it on Google Play</a></p>
<p><a href="${escapeHtml(options.iosUrl)}">Download on the App Store</a></p>
</body>
</html>`;

  return new Response(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
