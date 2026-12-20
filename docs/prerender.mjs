// Use the same Markdown resolver as the browser, including translated heading links.
import { readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'vite';
import { createElement } from 'react';
import { renderToStaticMarkup, renderToString } from 'react-dom/server';
import { scripts } from './src/film.js';
import { plain } from './src/search.js';

const site = process.env.DOCS_SITE_URL ? new URL(process.env.DOCS_SITE_URL) : null;
if (site && (!/^https?:$/.test(site.protocol) || site.search || site.hash || site.username || site.password))
  throw Error('DOCS_SITE_URL must be a public HTTP(S) directory URL');
if (site && !site.pathname.endsWith('/')) site.pathname += '/';
const sitemap = [];
const manifest = JSON.parse(await readFile('dist/.vite/manifest.json', 'utf8'));
const articleEntry = manifest['src/article-runtime.js'];
const homeEntry = manifest['src/home-runtime.js'];
if (!articleEntry) throw Error('Missing article runtime entry in Vite manifest');
if (!homeEntry) throw Error('Missing home runtime entry in Vite manifest');
const entryPreloads = (entry) => {
  const seen = new Set();
  const list = [];
  const visit = (item) => {
    for (const key of item.imports ?? []) {
      if (seen.has(key)) continue;
      seen.add(key);
      const dep = manifest[key];
      if (dep) {
        list.push(dep.file);
        visit(dep);
      }
    }
  };
  visit(entry);
  return list.map((file) => `<link rel="modulepreload" fetchpriority="low" href="./${file}">`).join('');
};
const entryTags = (entry) =>
  entryPreloads(entry) + `<script type="module" fetchpriority="low" src="./${entry.file}"></script>`;
const articleScripts = entryTags(articleEntry);
const homeScripts = entryTags(homeEntry);
const template = await readFile('dist/index.html', 'utf8');
// Inline only the minified CSS each page actually uses; modal CSS loads lazily on demand.
const loadCss = async (key) => {
  const entry = manifest[key];
  const cssFile = entry?.css?.[0] ?? (entry?.file?.endsWith('.css') ? entry.file : null);
  if (!cssFile) throw Error('Missing CSS entry in Vite manifest: ' + key);
  return readFile('dist/' + cssFile, 'utf8');
};
const [baseCss, articleCss, productCss, compareCss, homeCss] = await Promise.all([
  loadCss('src/base.css'),
  loadCss('src/article.css'),
  loadCss('src/product.css'),
  loadCss('src/compare.css'),
  loadCss('src/home.css'),
]);
const icon = await readFile('public/logo.svg', 'base64');
const iconUri = 'data:image/svg+xml;base64,' + icon;
const compactSvg = (html) =>
  html.replace(/<svg\b([^>]*)>/g, (match, attrs) => {
    if (!/lucide/.test(attrs)) return match;
    const keptClass = attrs.match(/lucide-(?:check|chevron-down)\b/)?.[0];
    const clean = attrs
      .replace(/\s+xmlns="http:\/\/www\.w3\.org\/2000\/svg"/g, '')
      .replace(/\s+(?:width|height)="24"/g, '')
      .replace(/\s+fill="none"/g, '')
      .replace(/\s+stroke="currentColor"/g, '')
      .replace(/\s+stroke-width="2"/g, '')
      .replace(/\s+stroke-linecap="round"/g, '')
      .replace(/\s+stroke-linejoin="round"/g, '')
      .replace(/\s+class="[^"]*"/g, keptClass ? ` class="${keptClass}"` : '');
    return `<svg${clean}>`;
  });
const dedupeSvgs = (html) => {
  const counts = new Map();
  for (const m of html.matchAll(/<svg\b[^>]*>([\s\S]*?)<\/svg>/g)) {
    const body = m[1];
    if (body.length < 24 || body.includes('<use')) continue;
    counts.set(body, (counts.get(body) ?? 0) + 1);
  }
  const symbols = new Map();
  let n = 0;
  for (const [body, count] of counts) {
    if (count >= 2) symbols.set(body, 'i' + n++);
  }
  if (!symbols.size) return { html, sprite: '' };
  const sprite =
    '<svg hidden aria-hidden="true"><defs>' +
    [...symbols].map(([body, id]) => `<symbol id="${id}" viewBox="0 0 24 24">${body}</symbol>`).join('') +
    '</defs></svg>';
  const next = html.replace(/<svg\b([^>]*)>([\s\S]*?)<\/svg>/g, (match, attrs, body) => {
    const id = symbols.get(body);
    return id ? `<svg${attrs}><use href="#${id}"/></svg>` : match;
  });
  return { html: next, sprite };
};
const baseShell = template
  .replace('href="./logo.svg"', 'href="' + iconUri + '"')
  .replace(/<link rel="stylesheet"[^>]*>\s*/g, '')
  .replace(/<link rel="modulepreload"[^>]*>\s*/g, '')
  .replace(/<script type="module"[^>]*><\/script>\s*/g, '');
const noscriptStyle =
  '<noscript><style>.static-nav{display:block;position:fixed;inset:0 0 auto;z-index:5;background:var(--panel);max-height:85vh;overflow-y:auto;border-bottom:1px solid var(--line)}:is(header,.motion,.film-start,.watch,.read-top,.code button,.home-code-tools button,.toc button,.mode-tabs){visibility:hidden}:is(.shot,.pin,.how-tabs button,.arena-grid button){pointer-events:none}:is(.comparison,.node-list,.explain){display:none}.static-content,[data-demo-panel],[data-start-panel]{display:block!important;padding-inline:24px}</style></noscript>';
const makeShell = (css, scripts) =>
  baseShell.replace('</head>', () => `<style>${css}</style>${noscriptStyle}${scripts}</head>`);
const shells = {
  home: makeShell(baseCss + homeCss, homeScripts),
  article: makeShell(baseCss + articleCss, articleScripts),
  product: makeShell(baseCss + articleCss + productCss, articleScripts),
  compare: makeShell(baseCss + articleCss + compareCss, articleScripts),
};
const escape = (value) => renderToStaticMarkup(createElement('span', null, value)).slice(6, -7);
const server = await createServer({
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
  appType: 'custom',
});
try {
  const { Markdown, imageSizes } = await server.ssrLoadModule('/src/markdown.jsx');
  const { App } = await server.ssrLoadModule('/src/main.jsx');
  const { languages, labels, loadGuide } = await server.ssrLoadModule('/src/catalog.js');
  const path = (lang, id) => {
    const file = './' + lang + '-' + id + '.html';
    return site ? new URL(file, site).href : file;
  };
  for (const lang of Object.keys(languages)) {
    const pages = await loadGuide(lang);
    const landingPage = pages.find((p) => p.id === 'home');
    landingPage.script = scripts[lang];
    const fragments = [
      landingPage.lead,
      ...landingPage.sections.flatMap(({ body }, i) => (i < 2 ? body.split(/\n\n+/).slice(1) : [body])),
    ];
    landingPage.copy = Object.fromEntries(
      fragments.map((text) => [text, renderToStaticMarkup(createElement(Markdown, null, text))]),
    );
    for (const page of pages) {
      const title = escape(page.title + ' · MateOne ' + labels[lang].split('|')[0]);
      const description = escape(plain(page.lead.split(/\n\n/)[0]).slice(0, 180) || page.title);
      // React emits responsive image hints with the markup. Let the browser
      // discover the first diagram before the locale and application scripts.
      const hints = [];
      const rawArticle = renderToString(
        createElement(App, { start: [lang, page.id], guide: pages, sizes: imageSizes }),
      ).replace(
        /<link rel="preload" as="image"[^>]*\/>/g,
        (hint) => {
          if (!/href="\.\/logo\.svg"/.test(hint) && !hints.includes(hint)) hints.push(hint);
          return '';
        },
      );
      const { html: article, sprite } = dedupeSvgs(
        compactSvg(rawArticle.replaceAll('src="./logo.svg"', 'src="' + iconUri + '"')),
      );
      if (page.id !== 'home' && !hints.some((h) => /fetchPriority="high"|fetchpriority="high"/i.test(h))) {
        const eagerImg = article.match(/<img\b[^>]*fetchPriority="high"[^>]*>/i)?.[0];
        if (eagerImg) {
          const srcset = eagerImg.match(/\bsrcSet="([^"]+)"/i)?.[1];
          const sizesAttr = eagerImg.match(/\bsizes="([^"]+)"/i)?.[1];
          const href = eagerImg.match(/\bsrc="([^"]+)"/i)?.[1];
          if (srcset && sizesAttr) {
            hints.push(
              `<link rel="preload" as="image" imagesrcset="${srcset}" imagesizes="${sizesAttr}" fetchpriority="high"/>`,
            );
          } else if (href) {
            hints.push(`<link rel="preload" as="image" href="${href}" fetchpriority="high"/>`);
          }
        }
      }
      const alternates = [...Object.keys(languages), 'x-default']
        .map(
          (code) =>
            `<link rel="alternate" hreflang="${code}" href="${path(code === 'x-default' ? 'en' : code, page.id)}">`,
        )
        .join('');
      const canonical = path(lang, page.id);
      sitemap.push('<url><loc>' + escape(canonical) + '</loc></url>');
      const social = [
        ['og:type', 'article'],
        ['og:title', title],
        ['og:description', description],
        ['og:site_name', 'MateOne'],
        ['og:url', escape(canonical)],
        ['og:image', site ? escape(new URL('readme/' + lang + '-cover.png', site).href) : ''],
      ]
        .filter(([, v]) => v)
        .map(([key, value]) => `<meta property="${key}" content="${value}">`)
        .join('');
      // Native links remain usable if JavaScript is disabled or the entry chunk is unavailable.
      const links = pages.map((p) => `<a href="./${lang}-${p.id}.html">${escape(p.menu)}</a>`).join('');
      const translations = Object.entries(languages)
        .map(([code, name]) => `<a lang="${code}" href="./${code}-${page.id}.html">${name}</a>`)
        .join('');
      const fallback = `<details class="static-nav"><summary>MateOne · ${labels[lang].split('|')[0]}</summary><nav>${translations}${links}</nav></details>`;
      const uiAttr = escape(labels[lang]);
      const pageShell = shells[page.id] ?? shells.article;
      const html = pageShell
        .replace('lang="zh-CN"', 'lang="' + lang + '" data-page="' + page.id + '" data-ui="' + uiAttr + '"')
        .replace(
          '<title>MateOne Docs</title>',
          () =>
            `${hints.join('')}<title>${title}</title><link rel="canonical" href="${path(lang, page.id)}">${alternates}<meta name="description" content="${description}">${social}`,
        )
        .replace('<div id="root"></div>', () => `${sprite}${fallback}<div id="root">${article}</div>`);
      await writeFile(`dist/${lang}-${page.id}.html`, html);
      if (lang === 'en' && page.id === 'home')
        await writeFile(
          'dist/index.html',
          html.replace(' data-page="home"', ' data-page="home" data-index="true"'),
        );
    }
  }
  if (site) {
    await writeFile(
      'dist/sitemap.xml',
      `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${sitemap.join('\n')}</urlset>`,
    );
  }
} finally {
  await server.close();
  for (const key of ['src/base.css', 'src/article.css', 'src/product.css', 'src/compare.css', 'src/home.css']) {
    const stub = manifest[key]?.file;
    if (stub?.endsWith('.js')) await rm('dist/' + stub, { force: true });
  }
  await rm('dist/.vite', { recursive: true, force: true });
}
