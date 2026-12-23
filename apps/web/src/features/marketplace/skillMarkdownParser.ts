export interface ParsedSkillFile {
  slug: string;
  name: string;
  summary: string;
  contentMarkdown: string;
  tags: string[];
}

function slugifySkillText(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^\/+/, '')
    .replace(/\.md$/i, '')
    .replace(/[^a-z0-9\u4e00-\u9fa5_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function humanizeSlug(slug: string): string {
  return slug
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function stripQuotes(val: string): string {
  const trimmed = val.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function parseFrontmatter(raw: string): { meta: Record<string, string>; tags: string[]; body: string } {
  const normalized = raw.replace(/\r\n/g, '\n');
  const match = normalized.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!match) {
    return { meta: {}, tags: [], body: normalized.trim() };
  }

  const meta: Record<string, string> = {};
  const tags: string[] = [];
  let inTagsList = false;

  for (const line of match[1].split('\n')) {
    const listItem = line.match(/^\s*-\s+(.+)$/);
    if (inTagsList && listItem) {
      const tag = stripQuotes(listItem[1]);
      if (tag) tags.push(tag);
      continue;
    }
    const kv = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (!kv) {
      inTagsList = false;
      continue;
    }
    const key = kv[1].toLowerCase();
    const val = kv[2].trim();
    inTagsList = key === 'tags' && !val;
    if (key === 'tags' && val) {
      const inner = val.replace(/^\[/, '').replace(/\]$/, '');
      for (const part of inner.split(',')) {
        const tag = stripQuotes(part);
        if (tag) tags.push(tag);
      }
      continue;
    }
    meta[key] = stripQuotes(val);
  }

  return { meta, tags, body: match[2].trim() };
}

function extractFirstHeading(markdown: string): string | null {
  const match = markdown.match(/^#\s+(.+)$/m);
  return match ? match[1].trim() : null;
}

function extractFirstSummaryParagraph(markdown: string): string {
  const lines = markdown.split('\n');
  const buf: string[] = [];
  let inFence = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('```')) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    if (!trimmed) {
      if (buf.length > 0) break;
      continue;
    }
    if (trimmed.startsWith('#') || trimmed.startsWith('>') || /^[-*]\s/.test(trimmed)) {
      continue;
    }
    buf.push(trimmed);
    if (buf.join(' ').length >= 140) break;
  }
  return buf.join(' ').slice(0, 180).trim();
}

export function parseSkillMarkdownFile(rawText: string, fileName?: string): ParsedSkillFile {
  const { meta, tags, body } = parseFrontmatter(rawText);
  const heading = extractFirstHeading(body);
  const fileBase = (fileName ?? '')
    .replace(/^.*[\\/]/, '')
    .replace(/\.(md|markdown|txt)$/i, '');
  const safeFileSlug =
    fileBase && fileBase.toLowerCase() !== 'skill' ? slugifySkillText(fileBase) : '';

  const name = meta.name || meta.title || heading || (safeFileSlug ? humanizeSlug(safeFileSlug) : 'Imported Skill');
  const slug =
    slugifySkillText(meta.slug || '') ||
    safeFileSlug ||
    slugifySkillText(meta.name || '') ||
    slugifySkillText(heading || '') ||
    'imported-skill';
  const summary = meta.summary || meta.description || extractFirstSummaryParagraph(body);
  const contentMarkdown = body || rawText.trim();

  return {
    slug,
    name,
    summary,
    contentMarkdown,
    tags: tags.length > 0 ? tags : ['imported'],
  };
}

export function normalizeMcpDisplayEndpoint(
  server: { name: string; endpointOrCommand: string },
  liveMcpBaseUrl: string,
): string {
  const base = (liveMcpBaseUrl || 'http://127.0.0.1:8084').replace(/\/+$/, '');
  const endpoint = (server.endpointOrCommand || '').trim();
  const isLocalRustGateway =
    /rust mcp gateway/i.test(server.name) ||
    /^https?:\/\/(?:127\.0\.0\.1|localhost):(?:8084|18084)\/mcp\/?$/i.test(endpoint);
  if (isLocalRustGateway) {
    return `${base}/mcp`;
  }
  return endpoint;
}
