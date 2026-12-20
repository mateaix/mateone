import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, minimum, limits, transferLimits, maxScriptRequests } from './budget.mjs';

function fixture({ url = 'https://example.org/en-home.html', mode = 'mobile', isHome = true } = {}) {
  const hero = isHome
    ? [{ url: '/diagrams/home-0-640.webp', resourceType: 'Image', transferSize: 12 * 1024 }]
    : [{ url: '/screens/r/en-models-640.webp', resourceType: 'Image', transferSize: 15 * 1024 }];
  return {
    finalDisplayedUrl: url,
    configSettings: { formFactor: mode },
    categories: Object.fromEntries(Object.keys(minimum).map((k) => [k, { score: 1 }])),
    audits: {
      ...Object.fromEntries(Object.entries(limits).map(([k, v]) => [k, { numericValue: v }])),
      'lcp-lazy-loaded': { score: 1 },
      'network-requests': {
        details: {
          items: [
            { url: '/assets/runtime.js', resourceType: 'Script', transferSize: 7 * 1024 },
            ...hero,
          ],
        },
      },
    },
  };
}

test('allows homepage within tightened budget', () => {
  const report = fixture();
  assert.deepEqual(evaluate(report, report.finalDisplayedUrl, 'mobile').issues, []);
});

test('allows inner page within inner transfer budget without requiring home hero', () => {
  const report = fixture({ url: 'https://example.org/en-models.html', mode: 'desktop', isHome: false });
  report.audits['network-requests'].details.items[1].transferSize =
    transferLimits.inner.desktop - 7 * 1024;
  assert.deepEqual(evaluate(report, report.finalDisplayedUrl, 'desktop', { pageId: 'models' }).issues, []);
  report.audits['network-requests'].details.items[1].transferSize++;
  assert.match(
    evaluate(report, report.finalDisplayedUrl, 'desktop', { pageId: 'models' }).issues[0],
    /Total transfer/,
  );
});

test('fails on missing metrics, redirects, low scores, lazy LCP, logo request, and eager lazy chunks', () => {
  const report = fixture({ url: 'https://example.org/ja-agents.html', mode: 'mobile', isHome: false });
  report.categories.seo.score = 0.99;
  report.categories.performance.score = 0.97;
  report.audits['lcp-lazy-loaded'].score = 0;
  delete report.audits['largest-contentful-paint'];
  report.audits['network-requests'].details.items.push(
    { resourceType: 'Script', url: '/assets/drawer-nav-123.js', transferSize: 4 * 1024 },
    { resourceType: 'Image', url: '/logo.svg', transferSize: 500 },
  );
  const { issues } = evaluate(report, 'https://example.org/en-agents.html', 'mobile', { pageId: 'agents' });
  for (const prefix of [
    'Unexpected page',
    'performance below',
    'seo below',
    'LCP image is lazy-loaded',
    'largest-contentful-paint exceeds',
    'Unexpected eager load',
    'Unexpected logo.svg request',
    'scriptBytes exceeds',
  ]) {
    assert.ok(issues.some((issue) => issue.startsWith(prefix)), prefix + ' in ' + JSON.stringify(issues));
  }
});

test('fails when cold-load script request count exceeds limit', () => {
  const report = fixture();
  const items = report.audits['network-requests'].details.items;
  for (let i = 0; i < maxScriptRequests; i++) {
    items.push({ url: `/assets/chunk-${i}.js`, resourceType: 'Script', transferSize: 200 });
  }
  assert.ok(
    evaluate(report, report.finalDisplayedUrl, 'mobile').issues.some((i) =>
      i.startsWith('Too many script requests'),
    ),
  );
});

test('detects duplicate responsive hero downloads and applies device-specific home limits', () => {
  const report = fixture();
  const items = report.audits['network-requests'].details.items;
  items.push({ ...items[1], url: '/diagrams/home-0.webp', transferSize: 1 });
  assert.deepEqual(evaluate(report, report.finalDisplayedUrl, 'mobile').issues, [
    'Expected one hero image request',
  ]);
  items.pop();
  items[1].transferSize = transferLimits.home.desktop - 7 * 1024;
  assert.match(evaluate(report, report.finalDisplayedUrl, 'mobile').issues[0], /Total transfer/);
  report.configSettings.formFactor = 'desktop';
  assert.deepEqual(evaluate(report, report.finalDisplayedUrl, 'desktop').issues, []);
  items[1].transferSize++;
  assert.match(evaluate(report, report.finalDisplayedUrl, 'desktop').issues[0], /Total transfer/);
});
