// Performance varies slightly with the runner. Also enforce deterministic transfer and loading budgets.
export const minimum = { performance: 98, accessibility: 100, 'best-practices': 100, seo: 100 };
export const maxScriptRequests = 3;
export const limits = {
  'largest-contentful-paint': 1600,
  'total-blocking-time': 100,
  'cumulative-layout-shift': 0.01,
  scriptBytes: 10 * 1024,
};

export const transferLimits = {
  home: { mobile: 60 * 1024, desktop: 90 * 1024 },
  inner: { mobile: 95 * 1024, desktop: 115 * 1024 },
};

const LAZY_CHUNKS = /\/assets\/(guide-|markdown-|FilmDesk-|scenes-|three-core-|film-player-|search-modal-|viewer-modal-|drawer-nav-|client-)/;

export function evaluate(report, url, mode, { pageId } = {}) {
  const isHome = pageId ? pageId === 'home' : /-home\.html(?:$|[?#])/.test(url);
  const issues = [];
  const metrics = {};
  if (report.runtimeError) issues.push(report.runtimeError.message);
  if (report.finalDisplayedUrl !== url || report.configSettings.formFactor !== mode)
    issues.push('Unexpected page or device');
  for (const [key, min] of Object.entries(minimum)) {
    const score = report.categories[key]?.score;
    if (!Number.isFinite(score) || score * 100 < min) issues.push(key + ' below ' + min);
    metrics[key] = Math.round(score * 100);
  }
  if (report.audits['lcp-lazy-loaded']?.score === 0) issues.push('LCP image is lazy-loaded');
  const requests = report.audits['network-requests']?.details?.items ?? [];
  const scripts = requests.filter((r) => r.resourceType === 'Script');
  if (!scripts.length) issues.push('No scripts measured');
  if (scripts.length > maxScriptRequests) issues.push('Too many script requests: ' + scripts.length);
  const maxTransfer = transferLimits[isHome ? 'home' : 'inner'][mode];
  metrics.transferBytes = requests.reduce((total, request) => total + request.transferSize, 0);
  if (!Number.isFinite(metrics.transferBytes) || metrics.transferBytes > maxTransfer)
    issues.push('Total transfer exceeds ' + maxTransfer + ' bytes or is missing');
  if (isHome) {
    const heroes = requests.filter((r) => /\/diagrams\/home-0(?:-\d+)?\.webp$/.test(r.url));
    if (heroes.length !== 1) issues.push('Expected one hero image request');
  }
  for (const request of requests) {
    if (request.statusCode >= 400 || request.failed) issues.push('Request failed ' + request.url);
    if (/\/logo\.svg(?:$|[?#])/.test(request.url)) issues.push('Unexpected logo.svg request ' + request.url);
    if (LAZY_CHUNKS.test(request.url)) issues.push('Unexpected eager load ' + request.url);
  }
  for (const [key, max] of Object.entries(limits)) {
    const value =
      key === 'scriptBytes'
        ? scripts.reduce((sum, r) => sum + r.transferSize, 0)
        : report.audits[key]?.numericValue;
    metrics[key] = value;
    if (!Number.isFinite(value) || value > max) issues.push(key + ' exceeds ' + max);
  }
  return { metrics, issues };
}
