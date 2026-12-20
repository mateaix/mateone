import { createServer } from 'node:http';
import { once } from 'node:events';
import { gzipSync } from 'node:zlib';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { extname } from 'node:path';
import lighthouse from 'lighthouse';
import desktop from 'lighthouse/core/config/desktop-config.js';
import { launch } from 'chrome-launcher';
import { evaluate, minimum } from './budget.mjs';

const ALL_LANGS = ['en', 'zh-CN', 'ja', 'es', 'ko'];
const ALL_MODES = ['mobile', 'desktop'];

const args = process.argv.slice(2);
const flag = (name) => args.find((a) => a.startsWith('--' + name + '='))?.slice(name.length + 3);
const hasFlag = (name) => args.includes('--' + name);

const dist = new URL('../dist/', import.meta.url);
const reports = new URL('./reports/', import.meta.url);
const types = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

const distFiles = await readdir(dist);
const allPageIds = distFiles
  .filter((name) => name.startsWith('en-') && name.endsWith('.html'))
  .map((name) => name.slice(3, -5))
  .sort((a, b) => (a === 'home' ? -1 : b === 'home' ? 1 : a.localeCompare(b)));

const langArg = flag('lang');
const pageArg = flag('pages');
const modeArg = flag('mode');
const noFail = hasFlag('no-fail');
const saveReports = !hasFlag('no-save');
const outFile = flag('out') || 'summary.json';

const langs = langArg ? langArg.split(',').filter(Boolean) : ALL_LANGS;
const modes = modeArg ? modeArg.split(',').filter(Boolean) : ALL_MODES;
const pages =
  !pageArg || pageArg === 'default'
    ? null
    : pageArg === 'home'
      ? ['home']
      : pageArg === 'all'
        ? allPageIds
        : pageArg === 'inner'
          ? allPageIds.filter((p) => p !== 'home')
          : pageArg.split(',').filter(Boolean);

for (const l of langs) if (!ALL_LANGS.includes(l)) throw Error('Unknown language: ' + l);
for (const m of modes) if (!ALL_MODES.includes(m)) throw Error('Unknown mode: ' + m);
if (pages) {
  for (const p of pages) if (!allPageIds.includes(p)) throw Error('Unknown page: ' + p);
}

// Default matrix covers every homepage in all 5 locales plus every inner page rotated across all 5 locales.
const targets = [];
if (!pages) {
  for (const lang of langs) {
    for (const mode of modes) targets.push({ page: 'home', lang, mode });
  }
  const innerIds = allPageIds.filter((p) => p !== 'home');
  innerIds.forEach((page, i) => {
    const lang = langs[i % langs.length];
    for (const mode of modes) targets.push({ page, lang, mode });
  });
} else {
  for (const page of pages) {
    for (const lang of langs) {
      for (const mode of modes) targets.push({ page, lang, mode });
    }
  }
}

// Serve the built site under a prefix with production-like text compression.
const server = createServer(async (req, res) => {
  try {
    const path = new URL(req.url, 'http://localhost').pathname;
    if (path === '/warmup.html') {
      res.setHeader('Content-Type', 'text/html');
      res.end('<!doctype html><title>Calibration</title><p>Ready</p>');
      return;
    }
    const mime = types[extname(path)];
    if (!mime || !/^\/docs\/[\w./-]+$/.test(path)) throw Error('Invalid path');
    const file = new URL('.' + path.slice('/docs'.length), dist);
    if (!file.href.startsWith(dist.href)) throw Error('Outside dist');
    let data = await readFile(file);
    res.setHeader('Content-Type', mime);
    if (/text|svg/.test(mime) && req.headers['accept-encoding']?.includes('gzip')) {
      data = gzipSync(data);
      res.setHeader('Content-Encoding', 'gzip');
    }
    res.end(data);
  } catch {
    res.writeHead(404).end();
  }
});
await mkdir(reports, { recursive: true });
server.listen(0, '127.0.0.1');
await once(server, 'listening');
let chrome;
const rows = [];
let failed = 0;
try {
  chrome = await launch({
    chromeFlags: ['--headless=new', '--no-first-run', '--disable-background-networking'],
  });
  // Initialize Lighthouse and Chrome without fetching any site assets.
  const base = 'http://127.0.0.1:' + server.address().port;
  await lighthouse(base + '/warmup.html', { port: chrome.port, logLevel: 'error', onlyCategories: ['performance'] });
  for (const { page, lang, mode } of targets) {
    const url = base + '/docs/' + lang + '-' + page + '.html';
    const { lhr } = await lighthouse(
      url,
      { port: chrome.port, logLevel: 'error', onlyCategories: Object.keys(minimum) },
      mode === 'desktop' ? desktop : undefined,
    );
    if (saveReports && targets.length <= 20) {
      const name = page === 'home' ? lang + '-' + mode + '.json' : lang + '-' + page + '-' + mode + '.json';
      await writeFile(new URL(name, reports), JSON.stringify(lhr));
    }
    const { metrics, issues } = evaluate(lhr, url, mode, { pageId: page });
    const lcpEl =
      lhr.audits['largest-contentful-paint-element']?.details?.items?.[0]?.items?.[0]?.node?.snippet ||
      lhr.audits['largest-contentful-paint-element']?.details?.items?.[0]?.node?.snippet ||
      '';
    const row = { page, lang, mode, ...metrics, ...(lcpEl ? { lcpEl: lcpEl.slice(0, 120) } : {}), issues };
    rows.push(row);
    const tag = `${lang}-${page}`.padEnd(22);
    const flagStr = issues.length ? ' | ' + issues.join(', ') : '';
    console.log(
      `${tag} ${mode.padEnd(7)} P:${metrics.performance} A:${metrics.accessibility} BP:${metrics['best-practices']} SEO:${metrics.seo} LCP:${Math.round(metrics['largest-contentful-paint'])} TBT:${Math.round(metrics['total-blocking-time'])} CLS:${metrics['cumulative-layout-shift'].toFixed(3)} JS:${(metrics.scriptBytes / 1024).toFixed(1)}K TOT:${(metrics.transferBytes / 1024).toFixed(1)}K${flagStr}`,
    );
    if (issues.length) {
      failed++;
      if (!noFail) process.exitCode = 1;
    }
  }
} finally {
  server.close();
  await chrome?.kill();
  await writeFile(new URL(outFile, reports), JSON.stringify(rows, null, 2));
  const summaryRows = rows.map(({ page, lang, mode, performance, accessibility, 'best-practices': bp, seo, 'largest-contentful-paint': lcp, 'total-blocking-time': tbt, 'cumulative-layout-shift': cls, scriptBytes, transferBytes }) => ({
    page,
    lang,
    mode,
    P: performance,
    A: accessibility,
    BP: bp,
    SEO: seo,
    LCP: Math.round(lcp),
    TBT: Math.round(tbt),
    CLS: +cls.toFixed(3),
    JS_K: +(scriptBytes / 1024).toFixed(1),
    TOT_K: +(transferBytes / 1024).toFixed(1),
  }));
  console.table(summaryRows);
  console.log(`Audited ${rows.length} runs, ${failed} with budget issues.`);
}
