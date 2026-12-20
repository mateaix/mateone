// Validate the actual output of a production build, including subdirectory deployments.
import { readdir, readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const files = await readdir('dist');
const pages = new Map();
for (const file of files.filter((name) => name.endsWith('.html'))) {
  pages.set(file, await readFile('dist/' + file, 'utf8'));
}
const languages = ['en', 'zh-CN', 'es', 'ja', 'ko'];
const topics = [...pages.keys()].filter((file) => file.startsWith('en-')).map((file) => file.slice(3));
assert.ok(topics.includes('home.html'));
assert.equal(pages.size, topics.length * languages.length + 1);
for (const topic of topics) {
  for (const lang of languages) assert.ok(pages.has(lang + '-' + topic), lang + '-' + topic);
}

for (const [file, html] of pages) {
  const canonical = file === 'index.html' ? 'en-home.html' : file;
  const lang = languages.find((code) => canonical.startsWith(code + '-'));
  const topic = canonical.slice(lang.length + 1);
  assert.ok(html.includes('<html lang="' + lang + '"'), file);
  assert.equal(html.match(/<h1>/g)?.length, 1, file);
  assert.match(html, /<meta name="description" content="[^"]+">/, file);
  assert.ok(
    html.includes('rel="canonical" href="') &&
      html.match(/rel="canonical" href="([^"]+)"/)[1].endsWith('/' + canonical),
    file,
  );
  for (const code of [...languages, 'x-default']) {
    const target = (code === 'x-default' ? 'en' : code) + '-' + topic;
    const url = html.match(new RegExp('hreflang="' + code + '" href="([^"]+)"'))?.[1];
    assert.ok(url?.endsWith('/' + target), file + ' → ' + code);
  }
  for (const [, path, anchor] of html.matchAll(/href="\.\/([\w-]+\.html)(?:#([^"]+))?"/g)) {
    assert.ok(pages.has(path), file + ' → ' + path);
    if (anchor) assert.ok(pages.get(path).includes('id="' + anchor + '"'), path + '#' + anchor);
  }
}
console.log('Verified ' + pages.size + ' static HTML pages.');
