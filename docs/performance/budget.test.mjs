import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, minimum, limits } from './budget.mjs';

function fixture() {
  return {
    finalDisplayedUrl: 'https://example.org/en-home.html',
    configSettings: { formFactor: 'mobile' },
    categories: Object.fromEntries(Object.keys(minimum).map((k) => [k, { score: 1 }])),
    audits: {
      ...Object.fromEntries(Object.entries(limits).map(([k, v]) => [k, { numericValue: v }])),
      'network-requests': {
        details: {
          items: [
            { url: '/assets/app.js', resourceType: 'Script', transferSize: limits.scriptBytes },
            { url: '/diagrams/home-0-640.webp', resourceType: 'Image', transferSize: 46 * 1024 },
          ],
        },
      },
    },
  };
}
test('allows the exact performance budget', () => {
  const report = fixture();
  assert.deepEqual(evaluate(report, report.finalDisplayedUrl, 'mobile').issues, []);
});
test('fails on missing metrics, redirects, low scores and eager or oversized scripts', () => {
  const report = fixture();
  report.categories.seo.score = 0.99;
  delete report.audits['largest-contentful-paint'];
  report.audits['network-requests'].details.items.push({
    resourceType: 'Script',
    url: '/assets/scenes-123.js',
    transferSize: 1,
  });
  const { issues } = evaluate(report, 'https://example.org/ja-home.html', 'mobile');
  for (const prefix of ['Unexpected page', 'seo below', 'largest-contentful-paint exceeds',
    'Unexpected eager load', 'scriptBytes exceeds', 'Total transfer exceeds']) {
    assert.ok(issues.some((issue) => issue.startsWith(prefix)), prefix);
  }
});

test('detects duplicate responsive downloads and applies device-specific transfer limits', () => {
  const report = fixture();
  const items = report.audits['network-requests'].details.items;
  items.push({ ...items[1], url: '/diagrams/home-0.webp', transferSize: 1 });
  const check = () => evaluate(report, report.finalDisplayedUrl, report.configSettings.formFactor);
  assert.equal(check().issues.length, 2);
  report.configSettings.formFactor = 'desktop';
  assert.deepEqual(check().issues, ['Expected one hero image request']);
  items.pop();
  items[1].transferSize = 76 * 1024;
  assert.deepEqual(check().issues, []);
  items[1].transferSize++;
  assert.match(check().issues[0], /Total transfer/);
});
