import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

// Reserve the final layout before offscreen screenshots are requested.
const sizes = {};
const folder = new URL('./public/', import.meta.url);
for (const file of readdirSync(folder, { recursive: true })) {
  if (!/\.(png|webp)$/.test(file)) continue;
  const path = file.replaceAll('\\', '/');
  if (!/^(screens|diagrams)\//.test(path) && !path.startsWith('architecture')) continue;
  if (path.startsWith('diagrams/home-')) continue;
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

export default defineConfig({
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            ...['zh-CN', 'en', 'es', 'ja', 'ko'].map((lang) => ({
              name: 'guide-' + lang,
              test: (id) => id.includes('/content/' + lang + '/') && id.includes('.md?raw'),
            })),
            { name: 'three-core', test: /three\.core\.js/ },
          ],
        },
      },
    },
  },
  define: { __IMAGE_SIZES__: JSON.stringify(sizes) },
});
