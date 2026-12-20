import { createServer } from 'node:http';
import { once } from 'node:events';
import { gzipSync } from 'node:zlib';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { extname } from 'node:path';
import lighthouse from 'lighthouse';
import desktop from 'lighthouse/core/config/desktop-config.js';
import { launch } from 'chrome-launcher';
import { evaluate, minimum } from './budget.mjs';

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
try {
  chrome = await launch({
    chromeFlags: ['--headless=new', '--no-first-run', '--disable-background-networking'],
  });
  // Initialize Lighthouse and Chrome without fetching any site assets.
  const base = 'http://127.0.0.1:' + server.address().port;
  await lighthouse(base + '/warmup.html', { port: chrome.port, logLevel: 'error', onlyCategories: ['performance'] });
  for (const lang of ['en', 'zh-CN', 'ja', 'es', 'ko']) {
    for (const mode of ['mobile', 'desktop']) {
      const url = base + '/docs/' + lang + '-home.html';
      const { lhr } = await lighthouse(
        url,
        { port: chrome.port, logLevel: 'error', onlyCategories: Object.keys(minimum) },
        mode === 'desktop' ? desktop : undefined,
      );
      await writeFile(new URL(lang + '-' + mode + '.json', reports), JSON.stringify(lhr));
      const { metrics, issues } = evaluate(lhr, url, mode);
      rows.push({ lang, mode, ...metrics });
      console.log(lang, mode, metrics.performance, issues.join(', '));
      if (issues.length) process.exitCode = 1;
    }
  }
} finally {
  server.close();
  await chrome?.kill();
  await writeFile(new URL('summary.json', reports), JSON.stringify(rows, null, 2));
  console.table(rows);
}
