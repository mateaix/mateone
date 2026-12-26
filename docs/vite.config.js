import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

// Reserve the final layout before offscreen screenshots are requested.
const sizes = {};
const folder = new URL('./public/', import.meta.url);
for (const file of readdirSync(folder, { recursive: true })) {
  if (!/\.(png|webp)$/.test(file)) continue;
  const path = file.replaceAll('\\', '/');
  if (!/^(screens|diagrams|tutorials)\//.test(path) && !path.startsWith('architecture')) continue;
  if (path.startsWith('diagrams/home-') || path.startsWith('screens/r/')) continue;
  const bytes = readFileSync(new URL(path, folder));
  if (file.endsWith('.webp')) {
    if (bytes.toString('ascii', 12, 16) !== 'VP8L' || bytes[20] !== 0x2f)
      throw new Error('Expected lossless WebP in ' + path);
    const dimensions = bytes.readUInt32LE(21);
    sizes['./' + path] = { width: 1 + (dimensions & 16383), height: 1 + ((dimensions >>> 14) & 16383) };
    continue;
  }
  const vector = path.replace(/\.png$/, '.svg');
  sizes['./' + path] = {
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
    vector: existsSync(new URL(vector, folder)) ? './' + vector : undefined,
  };
}
const responsiveDir = new URL('./screens/r/', folder);
if (existsSync(responsiveDir)) {
  for (const file of readdirSync(responsiveDir)) {
    const match = file.match(/^(.+)-(\d+)\.webp$/);
    if (!match) continue;
    const entry = sizes['./screens/' + match[1] + '.webp'];
    if (!entry) continue;
    (entry.variants ||= []).push({ w: Number(match[2]), path: './screens/r/' + file });
  }
  for (const entry of Object.values(sizes)) {
    entry.variants?.sort((a, b) => a.w - b.w);
  }
}

export default defineConfig({
  build: {
    manifest: true,
    rolldownOptions: {
      input: {
        index: 'index.html',
        article: 'src/article-runtime.js',
        home: 'src/home-runtime.js',
        'css-base': 'src/base.css',
        'css-article': 'src/article.css',
        'css-product': 'src/product.css',
        'css-compare': 'src/compare.css',
        'css-home': 'src/home.css',
      },
      output: {
        codeSplitting: {
          groups: [{ name: 'three-core', test: /three\.core\.js/ }],
        },
      },
    },
  },
  define: { __IMAGE_SIZES__: JSON.stringify(sizes) },
});
