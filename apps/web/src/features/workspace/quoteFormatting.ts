export function formatQuotePreviewText(raw: string): string {
  if (!raw) return '';
  return raw
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/^\s{0,3}#{1,6}\s+/, '')
        .replace(/^\s*>\s?/, '')
        .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/__([^_]+)__/g, '$1')
        .replace(/~~([^~]+)~~/g, '$1')
        .replace(/(^|[\s(\[])\*([^*\n]+)\*(?=[\s).,!?;:\]]|$)/g, '$1$2')
        .replace(/`([^`\n]+)`/g, '$1'),
    )
    .join('\n')
    .trim();
}
