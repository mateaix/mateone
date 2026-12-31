import { isLikelyBinaryFileName } from '../../lib/desktopDragDrop';

export type ReaderPreviewKind =
  | 'markdown'
  | 'html'
  | 'svg'
  | 'json'
  | 'csv'
  | 'image'
  | 'model3d'
  | 'pdf';

const MARKDOWN_EXTS = new Set(['.md', '.markdown', '.mdx', '.mdown', '.mkd']);
const HTML_EXTS = new Set(['.html', '.htm']);
const JSON_EXTS = new Set(['.json', '.jsonl', '.geojson', '.har']);
const CSV_EXTS = new Set(['.csv', '.tsv']);
const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.ico']);
const MODEL3D_EXTS = new Set(['.glb', '.gltf', '.obj']);

function getCleanExtension(pathOrName?: string | null): string {
  if (!pathOrName) return '';
  const clean = pathOrName.split('?')[0].split('#')[0].replace(/\\/g, '/');
  const base = clean.split('/').pop() ?? clean;
  const idx = base.lastIndexOf('.');
  if (idx < 0 || idx === base.length - 1) return '';
  return base.slice(idx).toLowerCase();
}

export function getReaderPreviewKind(path?: string | null): ReaderPreviewKind | null {
  const ext = getCleanExtension(path);
  if (!ext) return null;
  if (MARKDOWN_EXTS.has(ext)) return 'markdown';
  if (HTML_EXTS.has(ext)) return 'html';
  if (ext === '.svg') return 'svg';
  if (JSON_EXTS.has(ext)) return 'json';
  if (CSV_EXTS.has(ext)) return 'csv';
  if (IMAGE_EXTS.has(ext)) return 'image';
  if (MODEL3D_EXTS.has(ext)) return 'model3d';
  if (ext === '.pdf') return 'pdf';
  return null;
}

export function isBinaryReaderPreviewKind(kind: ReaderPreviewKind | null): boolean {
  return kind === 'image' || kind === 'model3d' || kind === 'pdf';
}

export function isParseableForCodeReader(pathOrName: string): boolean {
  const trimmed = pathOrName.trim();
  if (!trimmed) return false;
  if (getReaderPreviewKind(trimmed) !== null) return true;
  const normalized = trimmed.replace(/\\/g, '/');
  const base = normalized.split('/').pop() ?? normalized;
  return !isLikelyBinaryFileName(base);
}

export interface ParsedDelimitedTable {
  headers: string[];
  rows: string[][];
  totalRows: number;
  truncated: boolean;
}

/**
 * RFC-4180 compliant CSV/TSV parser supporting quoted fields, escaped quotes,
 * embedded commas/tabs, and CRLF/LF newlines inside quotes.
 */
export function parseDelimitedTable(
  text: string,
  delimiter: ',' | '\t' = ',',
  maxRows = 500,
): ParsedDelimitedTable {
  const cleaned = text.replace(/^\uFEFF/, '');
  if (!cleaned.trim()) {
    return { headers: [], rows: [], totalRows: 0, truncated: false };
  }

  const allRows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"' && field.length === 0) {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (cleaned[i + 1] === '\n') i += 1;
      row.push(field);
      field = '';
      if (row.length > 1 || row[0] !== '') {
        allRows.push(row);
      }
      row = [];
    } else if (ch === '\n') {
      row.push(field);
      field = '';
      if (row.length > 1 || row[0] !== '') {
        allRows.push(row);
      }
      row = [];
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.length > 1 || row[0] !== '') {
      allRows.push(row);
    }
  }

  if (allRows.length === 0) {
    return { headers: [], rows: [], totalRows: 0, truncated: false };
  }

  const headers = allRows[0];
  const dataRows = allRows.slice(1);
  const colCount = Math.max(
    headers.length,
    ...dataRows.slice(0, maxRows).map((r) => r.length),
  );
  const paddedHeaders = Array.from({ length: colCount }, (_, i) => headers[i] ?? `col_${i + 1}`);
  const truncated = dataRows.length > maxRows;
  const rows = dataRows
    .slice(0, maxRows)
    .map((r) => Array.from({ length: colCount }, (_, i) => r[i] ?? ''));

  return {
    headers: paddedHeaders,
    rows,
    totalRows: dataRows.length,
    truncated,
  };
}

export function formatJsonForPreview(
  raw: string,
  path?: string | null,
): { formatted: string; parseError: string | null } {
  const trimmed = raw.trim();
  if (!trimmed) return { formatted: '', parseError: null };
  const ext = getCleanExtension(path);

  if (ext === '.jsonl') {
    const lines = trimmed.split(/\r?\n/).filter((ln) => ln.trim().length > 0);
    const parsedItems: unknown[] = [];
    for (let i = 0; i < lines.length; i += 1) {
      try {
        parsedItems.push(JSON.parse(lines[i]));
      } catch (err) {
        return {
          formatted: raw,
          parseError: `Line ${i + 1}: ${err instanceof Error ? err.message : String(err)}`,
        };
      }
    }
    return { formatted: JSON.stringify(parsedItems, null, 2), parseError: null };
  }

  try {
    return { formatted: JSON.stringify(JSON.parse(trimmed), null, 2), parseError: null };
  } catch (err) {
    return {
      formatted: raw,
      parseError: err instanceof Error ? err.message : String(err),
    };
  }
}
