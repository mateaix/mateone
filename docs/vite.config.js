import { readdirSync, readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

// Reserve the final layout before offscreen screenshots are requested.
const sizes = {};
const folder = new URL('./public/', import.meta.url);
for (const file of readdirSync(folder, { recursive: true })) {
  if (!file.endsWith('.png')) continue;
  const path = file.replaceAll('\\', '/');
  const png = readFileSync(new URL(path, folder));
  sizes['./' + path] = { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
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
