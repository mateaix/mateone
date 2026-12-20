import { execFile } from 'node:child_process';
import { mkdir, readdir, readFile, stat, unlink } from 'node:fs/promises';
import { promisify } from 'node:util';
import { availableParallelism } from 'node:os';

const run = promisify(execFile);
const screensDir = new URL('../public/screens/', import.meta.url);
const outDir = new URL('./r/', screensDir);

await mkdir(outDir, { recursive: true });

const files = (await readdir(screensDir)).filter((name) => name.endsWith('.webp')).sort();

function readWebpWidth(buf) {
  if (buf.toString('ascii', 12, 16) === 'VP8L' && buf[20] === 0x2f) {
    return 1 + (buf.readUInt32LE(21) & 16383);
  }
  throw Error('Expected lossless VP8L WebP');
}

function targetWidths(origWidth) {
  if (origWidth >= 1800) return [480, 640, 760, 1140, 1520];
  if (origWidth >= 1000) return [480, 640, 760];
  if (origWidth >= 800) return [480, 640, 760];
  return [480, 640, origWidth];
}

const jobs = [];
for (const file of files) {
  const srcUrl = new URL(file, screensDir);
  const bytes = await readFile(srcUrl);
  const origWidth = readWebpWidth(bytes);
  const stem = file.slice(0, -5);
  for (const w of targetWidths(origWidth)) {
    if (w > origWidth) continue;
    jobs.push({
      file,
      srcPath: srcUrl.pathname,
      origSize: bytes.length,
      w,
      outPath: new URL(`${stem}-${w}.webp`, outDir).pathname,
    });
  }
}

console.log(`Generating ${jobs.length} responsive WebP variants from ${files.length} screenshots...`);

const concurrency = Math.max(2, Math.min(8, availableParallelism()));
let next = 0;
let kept = 0;
let skipped = 0;
let totalBytes = 0;

async function worker() {
  while (next < jobs.length) {
    const job = jobs[next++];
    const args =
      job.w === readWebpWidth(await readFile(job.srcPath))
        ? ['-q', '82', '-m', '6', '-quiet', job.srcPath, '-o', job.outPath]
        : ['-resize', String(job.w), '0', '-q', '82', '-m', '6', '-quiet', job.srcPath, '-o', job.outPath];
    await run('cwebp', args);
    const info = await stat(job.outPath);
    // Skip variants that are not smaller than the lossless original.
    if (info.size >= job.origSize) {
      await unlink(job.outPath);
      skipped++;
    } else {
      kept++;
      totalBytes += info.size;
    }
  }
}

await Promise.all(Array.from({ length: concurrency }, worker));
console.log(`Done: kept ${kept}, skipped ${skipped} (>= original), total ${(totalBytes / 1024 / 1024).toFixed(2)} MB.`);
