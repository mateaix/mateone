export interface ParsedLocalFileRef {
  raw: string;
  path: string;
  line?: number;
  col?: number;
  displayLabel: string;
}

const KNOWN_EXTENSIONS = new Set([
  'ts',
  'tsx',
  'js',
  'jsx',
  'mjs',
  'cjs',
  'rs',
  'java',
  'py',
  'go',
  'md',
  'json',
  'jsonc',
  'yaml',
  'yml',
  'toml',
  'xml',
  'css',
  'scss',
  'html',
  'sql',
  'sh',
  'bash',
  'zsh',
  'env',
  'txt',
  'kt',
  'swift',
  'c',
  'cpp',
  'h',
  'hpp',
  'vue',
  'svelte',
  'rb',
  'php',
  'lock',
  'plist',
  'conf',
  'ini',
  'png',
  'jpg',
  'jpeg',
  'webp',
  'gif',
  'bmp',
  'ico',
  'svg',
  'glb',
  'gltf',
  'obj',
  'mtl',
  'blend',
  'blend1',
  'fbx',
  'usd',
  'usdz',
  'stl',
  'mp4',
  'mov',
  'mkv',
  'exr',
  'hdr',
  'psd',
  'pdf',
  'csv',
  'tsv',
  'xlsx',
  'xls',
  'pptx',
  'docx',
  'zip',
]);

const KNOWN_EXTENSIONLESS = new Set([
  'Makefile',
  'Dockerfile',
  'CHANGELOG',
  'LICENSE',
  'README',
]);

function stripFileScheme(input: string): string {
  if (!input.startsWith('file://')) return input;
  const withoutScheme = input.slice('file://'.length);
  try {
    return decodeURIComponent(withoutScheme);
  } catch {
    return withoutScheme;
  }
}

export function parseLocalFileReference(token: string): ParsedLocalFileRef | null {
  const raw = token.trim();
  if (!raw || /[\s\r\n]/.test(raw)) return null;
  if (/^(https?:|mailto:|data:|javascript:|blob:)/i.test(raw)) return null;
  if (raw.startsWith('-')) return null;

  let candidate = stripFileScheme(raw);
  let line: number | undefined;
  let col: number | undefined;

  const hashLineMatch = /^(.+?)#L(\d+)(?:C(\d+))?$/i.exec(candidate);
  if (hashLineMatch) {
    candidate = hashLineMatch[1];
    line = Number(hashLineMatch[2]);
    col = hashLineMatch[3] ? Number(hashLineMatch[3]) : undefined;
  } else {
    const colonMatch = /^(.+?):(\d+)(?::(\d+))?$/.exec(candidate);
    if (colonMatch) {
      const possiblePath = colonMatch[1];
      // Guard against IP:port like 127.0.0.1:8082 or host:port like localhost:8082
      if (/^\d+(?:\.\d+){1,3}$/.test(possiblePath) || possiblePath === 'localhost') {
        return null;
      }
      candidate = possiblePath;
      line = Number(colonMatch[2]);
      col = colonMatch[3] ? Number(colonMatch[3]) : undefined;
    }
  }

  if (!candidate || /^\d+(?:\.\d+)+$/.test(candidate)) return null;

  const hasSlash = candidate.includes('/') || candidate.includes('\\');
  const segments = candidate.split(/[/\\]/).filter(Boolean);
  const basename = segments[segments.length - 1] ?? '';
  if (!basename) return null;

  const dotIdx = basename.lastIndexOf('.');
  const ext = dotIdx > 0 ? basename.slice(dotIdx + 1).toLowerCase() : '';
  const hasKnownExt = Boolean(ext && KNOWN_EXTENSIONS.has(ext));
  const isKnownFile = KNOWN_EXTENSIONLESS.has(basename);

  if (!hasKnownExt && !isKnownFile) {
    return null;
  }
  if (!hasSlash && !hasKnownExt && !isKnownFile) {
    return null;
  }

  const normalizedPath = candidate.replace(/\\/g, '/');
  const displayLabel = line ? `${normalizedPath}:${line}` : normalizedPath;

  return {
    raw,
    path: normalizedPath,
    line,
    col,
    displayLabel,
  };
}

function normalizeRootForCompare(root: string): string {
  return stripFileScheme(root).trim().replace(/\\/g, '/').replace(/\/+$/, '');
}

export function normalizeWorkspaceRelativePath(rawPath: string, workspaceRoot: string): string {
  const clean = stripFileScheme(rawPath).trim().replace(/\\/g, '/');
  const normRoot = normalizeRootForCompare(workspaceRoot);
  if (normRoot && normRoot !== '.' && clean.startsWith(`${normRoot}/`)) {
    return clean.slice(normRoot.length + 1);
  }
  if (normRoot && normRoot !== '.' && clean === normRoot) {
    return '.';
  }
  return clean.replace(/^\.\//, '');
}

export function resolveAbsolutePath(rawPath: string, workspaceRoot: string): string {
  const clean = stripFileScheme(rawPath).trim().replace(/\\/g, '/');
  if (clean.startsWith('/') || /^[A-Za-z]:\//.test(clean)) {
    return clean;
  }
  const rel = clean.replace(/^\.\//, '');
  const normRoot = normalizeRootForCompare(workspaceRoot);
  if (!normRoot || normRoot === '.') {
    return rel;
  }
  return `${normRoot}/${rel}`;
}

export interface QuickOpenFileDetail {
  path: string;
  mode: 'open' | 'attach';
  line?: number;
}

export function dispatchOpenLocalFile(
  path: string,
  mode: 'open' | 'attach',
  line?: number,
): void {
  if (typeof window === 'undefined') return;
  const detail: QuickOpenFileDetail = { path, mode, line };
  const w = window as unknown as {
    __mateonePendingQuickOpen?: QuickOpenFileDetail;
  };
  w.__mateonePendingQuickOpen = detail;
  window.dispatchEvent(new CustomEvent('mateone:quick-open-file', { detail }));
}
