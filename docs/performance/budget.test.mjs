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
          items: [{ url: '/assets/app.js', resourceType: 'Script', transferSize: limits.scriptBytes }],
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
  assert.equal(evaluate(report, 'https://example.org/ja-home.html', 'mobile').issues.length, 5);
});
