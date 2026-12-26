import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildStandaloneDocumentHtml,
  deriveOutcomeSnippet,
  extractDeliverablesFromMessage,
  extractHtmlTitle,
  isPreviewableHtmlSnippet,
  readSessionOutcomeSnippets,
  recordSessionOutcomeSnippet,
  sanitizeMermaidNodeLabels,
  slugifyDeliverableFilename,
  wrapHtmlForSandboxPreview,
} from '../deliverableArtifacts';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
  };
}

describe('deliverableArtifacts', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
  });

  it('detects previewable HTML snippets without intercepting tiny inline tags', () => {
    expect(isPreviewableHtmlSnippet('<div>hi</div>')).toBe(false);
    expect(
      isPreviewableHtmlSnippet(
        '<!doctype html><html><head><title>Demo</title></head><body><h1>Hello</h1></body></html>',
      ),
    ).toBe(true);
    expect(
      isPreviewableHtmlSnippet(
        '<section class="card"><h2>Pricing</h2><button>Upgrade Now</button></section>',
      ),
    ).toBe(true);
  });

  it('extracts HTML title and wraps fragments safely', () => {
    expect(
      extractHtmlTitle('<html><head><title>SaaS 定价页</title></head><body></body></html>', 'Fallback'),
    ).toBe('SaaS 定价页');
    expect(
      extractHtmlTitle('<section><h1><span>MateOne</span> Pro</h1></section>', 'Fallback'),
    ).toBe('MateOne Pro');
    expect(extractHtmlTitle('<div>no heading</div>', 'Fallback')).toBe('Fallback');

    const wrapped = wrapHtmlForSandboxPreview('<div class="demo">Hi</div>');
    expect(wrapped).toContain('<!doctype html>');
    expect(wrapped).toContain('<div class="demo">Hi</div>');
    expect(wrapped).toContain('localStorage');

    const fullDoc = '<!DOCTYPE html><html><head><title>App</title></head><body>OK</body></html>';
    const wrappedFull = wrapHtmlForSandboxPreview(fullDoc);
    expect(wrappedFull).toContain('<title>App</title>');
    expect(wrappedFull).toContain('localStorage');
    expect(wrappedFull).toContain('<body>OK</body>');

    const fullDocNoHead = '<!DOCTYPE html><html><body>OK</body></html>';
    const wrappedNoHead = wrapHtmlForSandboxPreview(fullDocNoHead);
    expect(wrappedNoHead).toContain('localStorage');
    expect(wrappedNoHead).toContain('<body>OK</body>');
  });

  it('extracts HTML prototypes and structured proposal documents with diagrams', () => {
    const htmlReply = [
      'Here is your pricing card:',
      '```html',
      '<!doctype html><html><head><title>Pricing Card</title></head><body><h1>Pricing</h1></body></html>',
      '```',
    ].join('\n');
    const htmlItems = extractDeliverablesFromMessage(htmlReply);
    expect(htmlItems).toHaveLength(1);
    expect(htmlItems[0]).toMatchObject({ kind: 'html', title: 'Pricing Card' });

    const longBody = 'API gateway rate limiting strategy with token bucket and sliding window. '.repeat(8);
    const docReply = [
      '## Background',
      longBody,
      '## Architecture',
      '```mermaid',
      'flowchart LR\n  A[Client] --> B[Gateway] --> C[Service]',
      '```',
      '## Rollout Plan',
      longBody,
    ].join('\n\n');
    const docItems = extractDeliverablesFromMessage(docReply);
    expect(docItems).toHaveLength(1);
    expect(docItems[0]).toMatchObject({
      kind: 'document',
      title: 'Background',
      sectionCount: 3,
      diagramCount: 1,
    });

    expect(extractDeliverablesFromMessage('Sure, done! Restarted the service.')).toEqual([]);
  });

  it('builds standalone formatted HTML and safe filenames', () => {
    expect(slugifyDeliverableFilename('API 网关限流方案 v1!', 'md')).toBe('API-网关限流方案-v1.md');
    expect(slugifyDeliverableFilename('!!!', 'html')).toBe('deliverable.html');

    const html = buildStandaloneDocumentHtml(
      'Spec',
      '# Title\n\n## Section\n\n- **Bold** item with `code`\n\n| A | B |\n| --- | --- |\n| 1 | 2 |',
    );
    expect(html).toContain('<!doctype html>');
    expect(html).toContain('<h1>Title</h1>');
    expect(html).toContain('<strong>Bold</strong>');
    expect(html).toContain('<table><thead><tr><th>A</th><th>B</th></tr></thead>');
    expect(html).toContain('@media print');
  });

  it('derives and persists concise session outcome snippets', () => {
    const htmlReply =
      '```html\n<!doctype html><html><head><title>Pricing UI</title></head><body><h1>Pricing UI</h1></body></html>\n```';
    expect(deriveOutcomeSnippet(htmlReply, true)).toBe('已生成原型：Pricing UI');
    expect(deriveOutcomeSnippet(htmlReply, false)).toBe('Prototype: Pricing UI');

    recordSessionOutcomeSnippet('sess-1', htmlReply, true);
    expect(readSessionOutcomeSnippets()).toEqual({
      'sess-1': '已生成原型：Pricing UI',
    });

    expect(deriveOutcomeSnippet('## 标题\n\n我们已经完成了整个模块的重构并补充了回归测试。', true)).toBe(
      '我们已经完成了整个模块的重构并补充了回归测试。',
    );
  });

  it('auto-quotes unquoted parentheses in Mermaid node labels without touching special shapes', () => {
    const raw = [
      'flowchart LR',
      '  A[Client] --> C[构建限流 Key (User/API)]',
      '  C --> D[(Redis)]',
      '  D --> E["Already (Quoted)"]',
    ].join('\n');
    expect(sanitizeMermaidNodeLabels(raw)).toBe(
      [
        'flowchart LR',
        '  A[Client] --> C["构建限流 Key (User/API)"]',
        '  C --> D[(Redis)]',
        '  D --> E["Already (Quoted)"]',
      ].join('\n'),
    );
  });
});
