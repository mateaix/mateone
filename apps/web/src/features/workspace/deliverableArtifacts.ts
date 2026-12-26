import { stripThinkingTags } from './workspaceTypes';

export interface HtmlDeliverable {
  kind: 'html';
  id: string;
  title: string;
  code: string;
  sizeBytes: number;
}

export interface DocumentDeliverable {
  kind: 'document';
  id: string;
  title: string;
  markdown: string;
  sectionCount: number;
  diagramCount: number;
  charCount: number;
}

export type DeliverableItem = HtmlDeliverable | DocumentDeliverable;

export const SESSION_OUTCOME_SNIPPETS_KEY = 'mateone.sessionOutcomeSnippets.v1';
export const SESSION_OUTCOME_SNIPPETS_EVENT = 'mateone:session-outcome-snippets';
const MAX_STORED_SNIPPETS = 120;

const HTML_STRUCTURAL_TAG_RE =
  /<(?:div|section|main|header|footer|article|form|table|nav|button|h[1-6]|ul|ol|canvas)\b/gi;
const FULL_HTML_DOC_RE = /<!doctype\s+html|<html\b/i;

export function sanitizeMermaidNodeLabels(code: string): string {
  return code.replace(
    /(\b[A-Za-z0-9_-]+)\[(?!["([/\\])([^\]\n]*[()][^\]\n]*)\]/g,
    (_full, nodeId: string, label: string) => {
      const escaped = label.trim().replace(/"/g, '&quot;');
      return `${nodeId}["${escaped}"]`;
    },
  );
}

export function isPreviewableHtmlSnippet(code: string): boolean {
  const trimmed = code.trim();
  if (trimmed.length < 40) return false;
  if (/<!doctype\s+html|<html\b|<body\b|<style\b|<script\b/i.test(trimmed)) {
    return true;
  }
  const matches = trimmed.match(HTML_STRUCTURAL_TAG_RE);
  return (matches?.length ?? 0) >= 2;
}

function stripInlineHtmlTags(input: string): string {
  return input.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
}

export function extractHtmlTitle(code: string, fallback: string): string {
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(code);
  if (titleMatch?.[1]) {
    const clean = stripInlineHtmlTags(titleMatch[1]);
    if (clean) return clean.slice(0, 60);
  }
  const headingMatch = /<h[12][^>]*>([\s\S]*?)<\/h[12]>/i.exec(code);
  if (headingMatch?.[1]) {
    const clean = stripInlineHtmlTags(headingMatch[1]);
    if (clean) return clean.slice(0, 60);
  }
  return fallback;
}

const SANDBOX_STORAGE_POLYFILL_SCRIPT = `<script>(function(){function mk(){var m={};return{getItem:function(k){return Object.prototype.hasOwnProperty.call(m,k)?m[k]:null;},setItem:function(k,v){m[String(k)]=String(v);},removeItem:function(k){delete m[String(k)];},clear:function(){m={};},key:function(i){var ks=Object.keys(m);return i>=0&&i<ks.length?ks[i]:null;},get length(){return Object.keys(m).length;}};}function ensure(n){try{var s=window[n];if(s){var t='__mo_t__';s.setItem(t,'1');s.removeItem(t);return;}}catch(e){}try{Object.defineProperty(window,n,{value:mk(),configurable:true});}catch(e){}}ensure('localStorage');ensure('sessionStorage');})();</script>`;

export function wrapHtmlForSandboxPreview(code: string): string {
  if (FULL_HTML_DOC_RE.test(code)) {
    const headMatch = code.match(/<head[^>]*>/i);
    if (headMatch && headMatch.index !== undefined) {
      const insertAt = headMatch.index + headMatch[0].length;
      return `${code.slice(0, insertAt)}${SANDBOX_STORAGE_POLYFILL_SCRIPT}${code.slice(insertAt)}`;
    }
    const htmlMatch = code.match(/<html[^>]*>/i);
    if (htmlMatch && htmlMatch.index !== undefined) {
      const insertAt = htmlMatch.index + htmlMatch[0].length;
      return `${code.slice(0, insertAt)}<head>${SANDBOX_STORAGE_POLYFILL_SCRIPT}</head>${code.slice(insertAt)}`;
    }
    return `${SANDBOX_STORAGE_POLYFILL_SCRIPT}${code}`;
  }
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  ${SANDBOX_STORAGE_POLYFILL_SCRIPT}
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 16px;
      background: #ffffff;
      color: #111827;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif;
      line-height: 1.5;
    }
  </style>
</head>
<body>
${code}
</body>
</html>`;
}

function utf8ByteLength(text: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(text).length;
  }
  return text.length;
}

export function formatBytesCompact(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  return kb >= 100 ? `${Math.round(kb)} KB` : `${kb.toFixed(1)} KB`;
}

export function extractDeliverablesFromMessage(
  rawContent: string,
  fallbacks?: { htmlTitle?: string; docTitle?: string },
): DeliverableItem[] {
  const clean = stripThinkingTags(rawContent ?? '').trim();
  if (!clean) return [];

  const htmlFallback = fallbacks?.htmlTitle ?? 'HTML Prototype';
  const docFallback = fallbacks?.docTitle ?? 'Document';

  const items: DeliverableItem[] = [];
  const htmlBlocks: HtmlDeliverable[] = [];
  let htmlTotalChars = 0;
  let diagramCount = 0;

  const fenceRe = /```([a-zA-Z0-9_+-]*)\s*\r?\n([\s\S]*?)```/g;
  let match: RegExpExecArray | null;
  while ((match = fenceRe.exec(clean)) !== null) {
    const lang = (match[1] ?? '').trim().toLowerCase();
    const code = (match[2] ?? '').replace(/\n$/, '');
    if ((lang === 'html' || lang === 'htm') && isPreviewableHtmlSnippet(code)) {
      htmlTotalChars += match[0].length;
      if (htmlBlocks.length < 3) {
        htmlBlocks.push({
          kind: 'html',
          id: `html-${htmlBlocks.length}`,
          title: extractHtmlTitle(code, htmlFallback),
          code,
          sizeBytes: utf8ByteLength(code),
        });
      }
    } else if (lang === 'mermaid' || lang === 'svg' || lang === 'xml+svg') {
      diagramCount += 1;
    }
  }

  items.push(...htmlBlocks);

  const htmlDominates = htmlBlocks.length > 0 && htmlTotalChars > clean.length * 0.75;
  if (!htmlDominates) {
    const markdownWithoutHtml = clean
      .replace(/```(?:html|htm)\s*\r?\n[\s\S]*?```/gi, '')
      .trim();
    const proseWithoutFences = markdownWithoutHtml.replace(/```[\s\S]*?```/g, '');
    const nonWhitespaceChars = proseWithoutFences.replace(/\s+/g, '').length;
    const headings = Array.from(proseWithoutFences.matchAll(/^#{1,3}\s+(.+)$/gm)).map((m) =>
      m[1].replace(/\*\*|`/g, '').trim(),
    );

    if (nonWhitespaceChars >= 380 && headings.length >= 2) {
      items.push({
        kind: 'document',
        id: 'doc-0',
        title: (headings[0] || docFallback).slice(0, 80),
        markdown: markdownWithoutHtml,
        sectionCount: headings.length,
        diagramCount,
        charCount: nonWhitespaceChars,
      });
    }
  }

  return items;
}

export function slugifyDeliverableFilename(title: string, ext: string): string {
  const cleanExt = ext.replace(/^\.+/, '') || 'txt';
  const slug = title
    .trim()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return `${slug || 'deliverable'}.${cleanExt}`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatInlineMarkdown(raw: string): string {
  let out = escapeHtml(raw);
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  out = out.replace(
    /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
    '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>',
  );
  return out;
}

function renderMarkdownBodyToHtml(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const htmlParts: string[] = [];
  let inCode = false;
  let codeLang = '';
  let codeLines: string[] = [];
  let listType: 'ul' | 'ol' | null = null;
  let quoteLines: string[] = [];
  let tableLines: string[] = [];

  const flushList = () => {
    if (!listType) return;
    htmlParts.push(`</${listType}>`);
    listType = null;
  };
  const flushQuote = () => {
    if (quoteLines.length === 0) return;
    htmlParts.push(`<blockquote>${quoteLines.map(formatInlineMarkdown).join('<br/>')}</blockquote>`);
    quoteLines = [];
  };
  const flushTable = () => {
    if (tableLines.length === 0) return;
    const rows = tableLines
      .map((row) =>
        row
          .replace(/^\||\|$/g, '')
          .split('|')
          .map((cell) => cell.trim()),
      )
      .filter((cells) => !cells.every((c) => /^:?-+:?$/.test(c)));
    if (rows.length > 0) {
      const [head, ...body] = rows;
      const thead = `<thead><tr>${head.map((c) => `<th>${formatInlineMarkdown(c)}</th>`).join('')}</tr></thead>`;
      const tbody =
        body.length > 0
          ? `<tbody>${body
              .map((r) => `<tr>${r.map((c) => `<td>${formatInlineMarkdown(c)}</td>`).join('')}</tr>`)
              .join('')}</tbody>`
          : '';
      htmlParts.push(`<table>${thead}${tbody}</table>`);
    }
    tableLines = [];
  };

  for (const line of lines) {
    const fenceMatch = /^```([a-zA-Z0-9_+-]*)/.exec(line.trim());
    if (fenceMatch) {
      if (inCode) {
        htmlParts.push(
          `<pre><code${codeLang ? ` class="language-${escapeHtml(codeLang)}"` : ''}>${escapeHtml(
            codeLines.join('\n'),
          )}</code></pre>`,
        );
        inCode = false;
        codeLang = '';
        codeLines = [];
      } else {
        flushList();
        flushQuote();
        flushTable();
        inCode = true;
        codeLang = fenceMatch[1] ?? '';
      }
      continue;
    }

    if (inCode) {
      codeLines.push(line);
      continue;
    }

    const trimmed = line.trim();
    if (!trimmed) {
      flushList();
      flushQuote();
      flushTable();
      continue;
    }

    if (trimmed.startsWith('|') && trimmed.endsWith('|') && trimmed.includes('|')) {
      flushList();
      flushQuote();
      tableLines.push(trimmed);
      continue;
    }
    flushTable();

    if (trimmed.startsWith('>')) {
      flushList();
      quoteLines.push(trimmed.replace(/^>\s?/, ''));
      continue;
    }
    flushQuote();

    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      flushList();
      const level = headingMatch[1].length;
      htmlParts.push(`<h${level}>${formatInlineMarkdown(headingMatch[2])}</h${level}>`);
      continue;
    }

    if (/^---+$|^\*\*\*+$/.test(trimmed)) {
      flushList();
      htmlParts.push('<hr/>');
      continue;
    }

    const ulMatch = /^[-*+]\s+(.+)$/.exec(trimmed);
    if (ulMatch) {
      if (listType !== 'ul') {
        flushList();
        listType = 'ul';
        htmlParts.push('<ul>');
      }
      htmlParts.push(`<li>${formatInlineMarkdown(ulMatch[1])}</li>`);
      continue;
    }

    const olMatch = /^\d+\.\s+(.+)$/.exec(trimmed);
    if (olMatch) {
      if (listType !== 'ol') {
        flushList();
        listType = 'ol';
        htmlParts.push('<ol>');
      }
      htmlParts.push(`<li>${formatInlineMarkdown(olMatch[1])}</li>`);
      continue;
    }

    flushList();
    htmlParts.push(`<p>${formatInlineMarkdown(trimmed)}</p>`);
  }

  if (inCode) {
    htmlParts.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
  }
  flushList();
  flushQuote();
  flushTable();

  return htmlParts.join('\n');
}

export function buildStandaloneDocumentHtml(title: string, markdown: string): string {
  const safeTitle = escapeHtml(title);
  const body = renderMarkdownBodyToHtml(markdown);
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${safeTitle}</title>
  <style>
    :root { color-scheme: light; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 48px 24px;
      background: #fafafa;
      color: #111827;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif;
      line-height: 1.7;
    }
    article {
      max-width: 780px;
      margin: 0 auto;
      padding: 40px 44px;
      background: #ffffff;
      border: 1px solid #e5e7eb;
      border-radius: 16px;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.04);
    }
    h1 { font-size: 28px; margin: 0 0 16px; letter-spacing: -0.02em; }
    h2 { font-size: 20px; margin: 28px 0 12px; padding-bottom: 6px; border-bottom: 1px solid #e5e7eb; }
    h3 { font-size: 16px; margin: 20px 0 8px; }
    p { margin: 10px 0; }
    ul, ol { margin: 10px 0; padding-left: 22px; }
    li { margin: 4px 0; }
    blockquote {
      margin: 14px 0;
      padding: 8px 14px;
      border-left: 3px solid #2563eb;
      background: #f8fafc;
      color: #374151;
      border-radius: 0 8px 8px 0;
    }
    code {
      padding: 1px 5px;
      border-radius: 4px;
      background: #f3f4f6;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 0.88em;
    }
    pre {
      overflow-x: auto;
      padding: 14px 16px;
      border-radius: 10px;
      background: #f8fafc;
      border: 1px solid #e5e7eb;
      line-height: 1.5;
    }
    pre code { padding: 0; background: transparent; }
    table {
      width: 100%;
      border-collapse: collapse;
      margin: 16px 0;
      font-size: 13.5px;
    }
    th, td {
      padding: 8px 12px;
      border: 1px solid #e5e7eb;
      text-align: left;
      vertical-align: top;
    }
    th { background: #f8fafc; font-weight: 600; }
    hr { border: 0; border-top: 1px solid #e5e7eb; margin: 24px 0; }
    @media print {
      body { padding: 0; background: #ffffff; }
      article { border: 0; box-shadow: none; padding: 0; max-width: 100%; }
    }
  </style>
</head>
<body>
  <article>
${body}
  </article>
</body>
</html>`;
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function printMarkdownAsPdf(title: string, markdown: string): void {
  if (typeof document === 'undefined') return;
  const html = buildStandaloneDocumentHtml(title, markdown);
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.setAttribute('aria-hidden', 'true');
  iframe.srcdoc = html;
  iframe.onload = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch {
      // fallback silently if printing blocked
    }
    window.setTimeout(() => {
      iframe.remove();
    }, 1500);
  };
  document.body.appendChild(iframe);
}

export function deriveOutcomeSnippet(rawContent: string, isZh = false): string | null {
  const deliverables = extractDeliverablesFromMessage(rawContent);
  const htmlItem = deliverables.find((d): d is HtmlDeliverable => d.kind === 'html');
  if (htmlItem) {
    return isZh ? `已生成原型：${htmlItem.title}` : `Prototype: ${htmlItem.title}`;
  }
  const docItem = deliverables.find((d): d is DocumentDeliverable => d.kind === 'document');
  if (docItem) {
    return isZh ? `已生成方案：${docItem.title}` : `Document: ${docItem.title}`;
  }
  const clean = stripThinkingTags(rawContent ?? '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^\s{0,3}(?:#{1,6}|>|\*|-|\+|\d+\.)\s+/gm, '');
  const firstLine = clean
    .split(/\r?\n/)
    .map((line) => line.replace(/\*\*|`|__/g, '').replace(/\s+/g, ' ').trim())
    .find((line) => line.length >= 6);
  if (!firstLine) return null;
  return firstLine.length > 56 ? `${firstLine.slice(0, 56)}…` : firstLine;
}

export function readSessionOutcomeSnippets(): Record<string, string> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(SESSION_OUTCOME_SNIPPETS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'string' && v.trim()) {
        out[k] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function recordSessionOutcomeSnippet(
  sessionId: string,
  rawContent: string,
  isZh = false,
): void {
  if (!sessionId || typeof localStorage === 'undefined') return;
  const snippet = deriveOutcomeSnippet(rawContent, isZh);
  if (!snippet) return;
  const current = readSessionOutcomeSnippets();
  if (current[sessionId] === snippet) return;
  const entries = Object.entries(current).filter(([k]) => k !== sessionId);
  entries.push([sessionId, snippet]);
  const trimmed = entries.slice(-MAX_STORED_SNIPPETS);
  const next: Record<string, string> = Object.fromEntries(trimmed);
  try {
    localStorage.setItem(SESSION_OUTCOME_SNIPPETS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SESSION_OUTCOME_SNIPPETS_EVENT));
  }
}
