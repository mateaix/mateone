import { createServer } from 'node:http';
import { once } from 'node:events';
import { gzipSync } from 'node:zlib';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import assert from 'node:assert/strict';
import { launch } from 'chrome-launcher';

const dist = new URL('../dist/', import.meta.url);
const types = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.gif': 'image/gif',
};

const server = createServer(async (req, res) => {
  try {
    const path = new URL(req.url, 'http://localhost').pathname;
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

class CDP {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id) {
        const slot = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) slot.reject(Error(msg.error.message));
        else slot.resolve(msg.result);
      } else if (msg.method) {
        for (const fn of this.listeners.get(msg.method) ?? []) fn(msg.params);
      }
    });
  }
  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }
  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text);
    }
    return res.result?.value;
  }
  close() {
    this.ws.close();
  }
}

async function waitFor(cdp, expr, timeoutMs = 6000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const val = await cdp.eval(expr);
    if (val) return val;
    await new Promise((r) => setTimeout(r, 80));
  }
  throw Error('Timed out waiting for: ' + expr);
}

server.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = 'http://127.0.0.1:' + server.address().port + '/docs/';
let chrome;
let cdp;

try {
  chrome = await launch({
    chromeFlags: ['--headless=new', '--no-first-run', '--disable-background-networking'],
  });
  const target = await fetch(`http://127.0.0.1:${chrome.port}/json/new?about:blank`, { method: 'PUT' }).then((r) =>
    r.json(),
  );
  cdp = new CDP(target.webSocketDebuggerUrl);
  await cdp.ready;
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Network.enable');

  const errors = [];
  const failedReqs = [];
  const requests = [];
  cdp.on('Runtime.exceptionThrown', (p) => errors.push(p.exceptionDetails?.text || 'exception'));
  cdp.on('Runtime.consoleAPICalled', (p) => {
    if (p.type === 'error') errors.push(p.args.map((a) => a.value ?? a.description).join(' '));
  });
  cdp.on('Network.requestWillBeSent', (p) => requests.push(p.request.url));
  cdp.on('Network.responseReceived', (p) => {
    if (p.response.status >= 400) failedReqs.push(`${p.response.status} ${p.response.url}`);
  });

  const pressKey = async (key, code, windowsVirtualKeyCode, modifiers = 0) => {
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode, modifiers });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode, modifiers });
  };
  const nav = async (file, width = 1280, height = 800) => {
    requests.length = 0;
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: width < 600,
    });
    const loaded = new Promise((resolve) => {
      const handler = () => {
        cdp.listeners.get('Page.loadEventFired').splice(cdp.listeners.get('Page.loadEventFired').indexOf(handler), 1);
        resolve();
      };
      cdp.on('Page.loadEventFired', handler);
    });
    await cdp.send('Page.navigate', { url: base + file });
    await loaded;
    await new Promise((r) => setTimeout(r, 150));
  };

  // 1. Homepage desktop interactions.
  await nav('en-home.html', 1280, 800);
  assert.ok(!requests.some((u) => u.endsWith('/logo.svg')), 'logo.svg should be inlined (0 requests)');
  assert.ok(!requests.some((u) => /\/assets\/(guide-|markdown-|scenes-|three-core-|FilmDesk-|film-player-|search-modal-|viewer-modal-|client-)/.test(u)), 'home cold load must not request lazy chunks');
  assert.equal(await cdp.eval(`document.querySelector('aside') === null`), true, 'homepage should have no left sidebar');
  assert.equal(await cdp.eval(`document.querySelectorAll('.top-nav a').length`), 6, 'homepage top nav should have 6 links');
  assert.equal(await cdp.eval(`document.querySelectorAll('#compare tbody tr').length`), 6, 'compare table should have 6 rows');
  assert.ok((await cdp.eval(`document.querySelectorAll('svg symbol[id^="i"]').length`)) > 0, 'expected inline SVG sprite symbols');
  assert.ok((await cdp.eval(`document.querySelectorAll('svg use[href^="#i"]').length`)) > 0, 'expected SVG <use> references');

  // Theme switch dark -> light -> dark.
  await cdp.eval(`document.querySelectorAll('.controls button[aria-expanded]')[1].click()`);
  await waitFor(cdp, `document.querySelectorAll('.pop button').length === 3`);
  await cdp.eval(`document.querySelectorAll('.pop button')[1].focus()`);
  await cdp.eval(`document.querySelectorAll('.pop button')[1].click()`);
  assert.equal(await cdp.eval(`document.documentElement.dataset.theme`), 'light');
  assert.equal(await cdp.eval(`localStorage.getItem('docs.theme')`), 'light');
  await cdp.eval(`document.querySelectorAll('.controls button[aria-expanded]')[1].click()`);
  await cdp.eval(`document.querySelectorAll('.pop button')[0].click()`);
  assert.equal(await cdp.eval(`document.documentElement.dataset.theme`), 'dark');

  // Language dropdown open & Escape focus return.
  await cdp.eval(`document.querySelectorAll('.controls button[aria-expanded]')[0].click()`);
  assert.equal(await cdp.eval(`document.querySelectorAll('.pop a').length`), 5);
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
  assert.equal(await cdp.eval(`document.querySelector('.pop') === null`), true);
  assert.equal(
    await cdp.eval(`document.activeElement === document.querySelectorAll('.controls button[aria-expanded]')[0]`),
    true,
  );

  // Diagram pin switch.
  const beforeExplain = await cdp.eval(`document.querySelector('#detail-0')?.textContent`);
  await cdp.eval(`document.querySelectorAll('.diagram .pin')[1].click()`);
  const afterExplain = await cdp.eval(`document.querySelector('#detail-0')?.textContent`);
  assert.notEqual(beforeExplain, afterExplain);
  assert.match(afterExplain, /^02\s*\/\s*0/);

  // #product-video lazy activation & chapter seek.
  await cdp.eval(`document.querySelector('[data-video-seek="7.6"]').click()`);
  assert.equal(await cdp.eval(`document.querySelector('[data-demo-video]').hidden`), false);
  assert.match(await cdp.eval(`document.querySelector('[data-demo-video]').getAttribute('src') || ''`), /mateone-demo\.mp4$/);
  assert.equal(await cdp.eval(`document.querySelector('[data-video-seek="7.6"]').getAttribute('aria-pressed')`), 'true');

  // #live-demo mode switcher + Arena A/B check.
  await cdp.eval(`document.querySelector('[data-demo-tab="arena"]').click()`);
  assert.equal(await cdp.eval(`document.querySelector('[data-demo-panel="arena"]').hidden`), false);
  const arenaBefore = await cdp.eval(`document.querySelector('.arena-status p').textContent`);
  await cdp.eval(`document.querySelector('[data-arena-choice="0"]').click()`);
  const arenaAfter = await cdp.eval(`document.querySelector('.arena-status p').textContent`);
  assert.notEqual(arenaBefore, arenaAfter);
  await cdp.eval(`document.querySelector('[data-demo-tab="team"]').click()`);
  assert.equal(await cdp.eval(`document.querySelector('[data-demo-panel="team"]').hidden`), false);

  // #how 5-tab walkthrough swaps image.
  const howImgBefore = await cdp.eval(`document.querySelector('.how-stage img').getAttribute('src')`);
  await cdp.eval(`document.querySelector('[data-how-tab="2"]').click()`);
  const howImgAfter = await cdp.eval(`document.querySelector('.how-stage img').getAttribute('src')`);
  assert.notEqual(howImgBefore, howImgAfter);

  // #start mode switcher & Copy feedback.
  await cdp.eval(`document.querySelector('[data-start-tab="team"]').click()`);
  assert.equal(await cdp.eval(`document.querySelector('[data-start-panel="team"]').hidden`), false);
  const homeCopyBefore = await cdp.eval(`document.querySelector('[data-start-panel="team"] .home-code-tools button').textContent.trim()`);
  await cdp.eval(`document.querySelector('[data-start-panel="team"] .home-code-tools button').click()`);
  await new Promise((r) => setTimeout(r, 150));
  const homeCopyAfter = await cdp.eval(`document.querySelector('[data-start-panel="team"] .home-code-tools button').textContent.trim()`);
  assert.notEqual(homeCopyBefore, homeCopyAfter);

  // #faq accordion toggle.
  assert.equal(await cdp.eval(`document.querySelectorAll('.faq-list details')[0].open`), true);
  await cdp.eval(`document.querySelectorAll('.faq-list summary')[1].click()`);
  assert.equal(await cdp.eval(`document.querySelectorAll('.faq-list details')[1].open`), true);

  // Watch film player lazy mount & close.
  await cdp.eval(`document.querySelector('.hero-actions .watch').click()`);
  await waitFor(cdp, `document.querySelector('.film-desk') !== null`);
  await cdp.eval(`document.querySelector('.film-exit').click()`);
  await waitFor(cdp, `document.querySelector('.film') === null`);
  console.log('✓ en-home.html desktop (no sidebar, top nav, theme, lang+Esc, pins, #live-demo, #how, #compare, #start, #faq, film)');

  // 2. Homepage mobile drawer.
  await nav('en-home.html', 390, 844);
  await cdp.eval(`document.querySelector('.mobile').click()`);
  await waitFor(cdp, `document.querySelector('dialog.drawer[open]') !== null`);
  assert.equal(await cdp.eval(`document.querySelectorAll('dialog.drawer details.nav-group').length`), 5);
  await cdp.eval(`document.querySelector('dialog.drawer button').click()`);
  assert.equal(await cdp.eval(`document.querySelector('dialog.drawer') === null`), true);
  console.log('✓ en-home.html mobile (collapsible navigation drawer)');

  // 3. Product page top nav, collapsible sidebar, comparison, lazy search, lazy zoom viewer.
  await nav('en-product.html', 1280, 800);
  assert.ok(!requests.some((u) => u.endsWith('/logo.svg')), 'product logo.svg should be inlined');
  assert.equal(await cdp.eval(`document.querySelectorAll('.top-nav a').length`), 6, 'inner top nav should have 6 links');
  assert.equal(await cdp.eval(`document.querySelectorAll('aside details.nav-group[open]').length`), 1, 'only active group should be open');
  assert.equal(await cdp.eval(`document.querySelectorAll('aside details.nav-group').length`), 5, 'all 5 groups should exist');
  const beforeCmp = await cdp.eval(`document.querySelector('.comparison [role="status"]').textContent`);
  await cdp.eval(`document.querySelectorAll('.comparison button')[1].click()`);
  const afterCmp = await cdp.eval(`document.querySelector('.comparison [role="status"]').textContent`);
  assert.notEqual(beforeCmp, afterCmp);
  assert.equal(await cdp.eval(`document.querySelectorAll('.comparison button')[1].getAttribute('aria-pressed')`), 'true');

  // Lazy search modal.
  await cdp.eval(`document.querySelector('.find').click()`);
  await waitFor(cdp, `document.querySelector('dialog.search output')?.getAttribute('aria-busy') === 'false'`);
  await cdp.eval(`(() => { const el = document.querySelector('dialog.search input'); el.value = 'arena'; el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  assert.ok((await cdp.eval(`document.querySelectorAll('dialog.search mark').length`)) > 0, 'search highlights missing');
  await pressKey('Escape', 'Escape', 27);
  await waitFor(cdp, `document.querySelector('dialog.search') === null`);

  // Lazy screenshot zoom viewer uses lossless original, not /screens/r/.
  await cdp.eval(`document.querySelector('.shot').click()`);
  await waitFor(cdp, `document.querySelector('dialog.zoom[open]') !== null`);
  const origSrc = await cdp.eval(`document.querySelector('dialog.zoom img').getAttribute('src')`);
  assert.ok(origSrc.includes('./screens/') && !origSrc.includes('/screens/r/'), 'zoom viewer must use original: ' + origSrc);
  await cdp.eval(`document.querySelectorAll('.viewer-bar button')[2].click()`);
  assert.equal(await cdp.eval(`document.querySelectorAll('.viewer-bar button')[1].textContent`), '2×');
  await cdp.eval(`document.querySelectorAll('.viewer-bar button')[0].click()`);
  assert.equal(await cdp.eval(`document.querySelectorAll('.viewer-bar button')[1].textContent`), '1×');
  await cdp.eval(`document.querySelectorAll('.viewer-bar button')[3].click()`);
  assert.equal(await cdp.eval(`document.querySelector('dialog.zoom') === null`), true);
  console.log('✓ en-product.html (comparison, lazy search + highlight, lazy zoom viewer)');

  // 4. Install page code copy button.
  await nav('en-install.html', 1280, 800);
  const copyBefore = await cdp.eval(`document.querySelector('.code button').textContent.trim()`);
  await cdp.eval(`document.querySelector('.code button').click()`);
  await new Promise((r) => setTimeout(r, 150));
  const copyAfter = await cdp.eval(`document.querySelector('.code button').textContent.trim()`);
  assert.notEqual(copyBefore, copyAfter, 'copy button did not update feedback text');
  console.log('✓ en-install.html (code copy feedback)');

  // 5. zh-CN compare page + Ctrl+K search.
  await nav('zh-CN-compare.html', 1280, 800);
  assert.equal(await cdp.eval(`document.documentElement.lang`), 'zh-CN');
  await pressKey('k', 'KeyK', 75, 2);
  await waitFor(cdp, `document.querySelector('dialog.search output')?.getAttribute('aria-busy') === 'false'`);
  await pressKey('Escape', 'Escape', 27);
  console.log('✓ zh-CN-compare.html (Ctrl+K lazy Chinese search)');

  // 6. Changelog pages (en + zh-CN) top-nav active highlight.
  await nav('en-changelog.html', 1280, 800);
  assert.equal(await cdp.eval(`document.querySelector('h1')?.textContent.trim()`), 'Changelog');
  assert.equal(await cdp.eval(`document.querySelector('.top-nav a[aria-current="page"]')?.textContent.trim()`), 'Changelog');
  await nav('zh-CN-changelog.html', 1280, 800);
  assert.equal(await cdp.eval(`document.querySelector('h1')?.textContent.trim()`), '更新日志');
  assert.equal(await cdp.eval(`document.querySelector('.top-nav a[aria-current="page"]')?.textContent.trim()`), '更新日志');
  console.log('✓ en-changelog.html & zh-CN-changelog.html (top-nav active state)');

  assert.deepEqual(failedReqs, [], 'Failed HTTP requests: ' + failedReqs.join(', '));
  assert.deepEqual(errors, [], 'Console/runtime errors: ' + errors.join(', '));
  console.log('All interactive smoke checks passed with 0 errors.');
} finally {
  cdp?.close();
  await chrome?.kill();
  server.close();
}
