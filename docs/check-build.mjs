// Validate the actual output of a production build, including subdirectory deployments.
import { readdir, readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const files = await readdir('dist');
const pages = new Map();
for (const file of files.filter((name) => name.endsWith('.html'))) {
  pages.set(file, await readFile('dist/' + file, 'utf8'));
}
const repository = 'https://github.com/mateaix/mateone';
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
  assert.ok(html.includes(`href="${repository}"`), file + ': missing source link');
  if (topic === 'install.html') {
    assert.ok(html.includes('git clone ' + repository + '.git'), file + ': incorrect clone command');
    const readme = await readFile(lang === 'en' ? '../README.md' : '../README.' + lang + '.md', 'utf8');
    assert.ok(readme.includes('git clone ' + repository + '.git'), lang + ': incorrect README clone command');
  }
  assert.doesNotMatch(
    html,
    /<link[^>]+href="\.\/assets\/(guide-|markdown-|scenes-|three-core-|FilmDesk-|film-player-|search-modal-|viewer-modal-)/,
    file,
  );
  if (topic === 'home.html') {
    assert.match(html, /<script type="module"[^>]*src="\.\/assets\/home-[^"]+\.js"/, file + ': missing home runtime');
    assert.ok(!html.includes('id="home-guide"'), file + ': unexpected inline home-guide JSON');
    for (const index of [0, 1]) {
      for (const width of [480, 640, 800, 1040, 1120, 1280]) {
        const poster = `diagrams/home-${index}-${width}.webp`;
        assert.ok(html.includes(poster + ' ' + width + 'w'), file + ': ' + poster);
        // Responsive posters are simple lossy WebP frames with a 5:2 stage.
        const bytes = await readFile('dist/' + poster);
        assert.equal(bytes.toString('ascii', 8, 16), 'WEBPVP8 ', poster);
        assert.equal(bytes.readUInt16LE(26) & 0x3fff, width, poster);
        assert.equal(bytes.readUInt16LE(28) & 0x3fff, width * 2 / 5, poster);
      }
    }
  }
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
  for (const [, variant, desc] of html.matchAll(/\.\/(screens\/r\/[\w.-]+\.webp)\s+(\d+)w/g)) {
    const bytes = await readFile('dist/' + variant);
    const chunk = bytes.toString('ascii', 8, 16);
    let width;
    if (chunk === 'WEBPVP8 ') width = bytes.readUInt16LE(26) & 0x3fff;
    else if (chunk === 'WEBPVP8L') width = 1 + (bytes.readUInt32LE(21) & 0x3fff);
    else throw Error(file + ': unexpected WebP format in ' + variant);
    assert.equal(width, Number(desc), file + ': ' + variant + ' width mismatch');
  }
}
console.log('Verified ' + pages.size + ' static HTML pages.');
