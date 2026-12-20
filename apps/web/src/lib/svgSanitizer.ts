const DANGEROUS_BLOCK_RE =
  /<\s*(script|iframe|object|embed|foreignObject|link|meta|base)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi;

const DANGEROUS_SELF_CLOSING_RE =
  /<\s*(script|iframe|object|embed|foreignObject|link|meta|base)\b[^>]*\/?\s*>/gi;

const INLINE_EVENT_ATTR_RE =
  /\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi;

const UNSAFE_URL_ATTR_RE =
  /(\s+(?:xlink:)?(?:href|src)\s*=\s*)(?:"\s*(?:javascript|vbscript|data\s*:\s*text\/html)[^"]*"|'\s*(?:javascript|vbscript|data\s*:\s*text\/html)[^']*')/gi;

export function sanitizeSvgMarkup(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const match = /<svg\b[\s\S]*<\/svg\s*>/i.exec(trimmed);
  if (!match) return null;

  let clean = match[0];
  clean = clean.replace(DANGEROUS_BLOCK_RE, '');
  clean = clean.replace(DANGEROUS_SELF_CLOSING_RE, '');
  clean = clean.replace(INLINE_EVENT_ATTR_RE, '');
  clean = clean.replace(UNSAFE_URL_ATTR_RE, '$1""');

  return clean;
}
