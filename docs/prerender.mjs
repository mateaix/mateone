// Use the same Markdown resolver as the browser, including translated heading links.
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'vite';
import { createElement } from 'react';
import { renderToStaticMarkup, renderToString } from 'react-dom/server';
import { plain } from './src/search.js';

const site = process.env.DOCS_SITE_URL ? new URL(process.env.DOCS_SITE_URL) : null;
if (site && (!/^https?:$/.test(site.protocol) || site.search || site.hash || site.username || site.password))
  throw Error('DOCS_SITE_URL must be a public HTTP(S) directory URL');
if (site && !site.pathname.endsWith('/')) site.pathname += '/';
const sitemap = [];
const assets = await readdir('dist/assets');
const template = await readFile('dist/index.html', 'utf8');
const escape = (value) => renderToStaticMarkup(createElement('span', null, value)).slice(6, -7);
const server = await createServer({
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
  appType: 'custom',
});
try {
  const { App } = await server.ssrLoadModule('/src/main.jsx');
  const { languages, labels, loadGuide } = await server.ssrLoadModule('/src/catalog.js');
  const path = (lang, id) => {
    const file = './' + lang + '-' + id + '.html';
    return site ? new URL(file, site).href : file;
  };
  for (const lang of Object.keys(languages)) {
    const chunk = assets.find((file) => file.startsWith('guide-' + lang + '-') && file.endsWith('.js'));
    if (!chunk) throw Error('Missing guide bundle for ' + lang);
    const preload = `<link rel="modulepreload" href="./assets/${chunk}">`;
    const pages = await loadGuide(lang);
    for (const page of pages) {
      const title = escape(page.title + ' · MateOne ' + labels[lang].split('|')[0]);
      const description = escape(plain(page.lead.split(/\n\n/)[0]).slice(0, 180) || page.title);
      const article = renderToString(createElement(App, { start: [lang, page.id], guide: pages }));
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
      const html = template
        .replace('lang="zh-CN"', 'lang="' + lang + '" data-static="true" data-page="' + page.id + '"')
        .replace(
          '<title>MateOne Docs</title>',
          () =>
            `${preload}<title>${title}</title><link rel="canonical" href="${path(lang, page.id)}">${alternates}<meta name="description" content="${description}">${social}`,
        )
        .replace('<div id="root"></div>', () => `${fallback}<div id="root">${article}</div>`);
      await writeFile(`dist/${lang}-${page.id}.html`, html);
      if (lang === 'en' && page.id === 'home')
        await writeFile('dist/index.html', html.replace(' data-page="home"', '').replace(preload, ''));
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
}
