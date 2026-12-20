// Performance varies with the runner. Also enforce deterministic network limits.
export const minimum = { performance: 95, accessibility: 100, 'best-practices': 100, seo: 100 };
export const limits = {
  'largest-contentful-paint': 2200,
  'total-blocking-time': 150,
  'cumulative-layout-shift': 0.05,
  scriptBytes: 94 * 1024,
};

const transferLimits = { mobile: 140 * 1024, desktop: 170 * 1024 };

export function evaluate(report, url, mode) {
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
  const requests = report.audits['network-requests']?.details?.items ?? [];
  const scripts = requests.filter((r) => r.resourceType === 'Script');
  if (!scripts.length) issues.push('No scripts measured');
  metrics.transferBytes = requests.reduce((total, request) => total + request.transferSize, 0);
  if (!Number.isFinite(metrics.transferBytes) || metrics.transferBytes > transferLimits[mode])
    issues.push('Total transfer exceeds ' + transferLimits[mode] + ' bytes or is missing');
  const heroes = requests.filter((r) => /\/diagrams\/home-0(?:-\d+)?\.webp$/.test(r.url));
  if (heroes.length !== 1) issues.push('Expected one hero image request');
  for (const request of requests) {
    if (request.statusCode >= 400 || request.failed) issues.push('Request failed ' + request.url);
    if (/\/assets\/(guide-|markdown-|FilmDesk-|scenes-|three-core-)/.test(request.url))
      issues.push('Unexpected eager load ' + request.url);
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
