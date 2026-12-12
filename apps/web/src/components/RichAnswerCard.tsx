import { useMemo, useState } from 'react';
import { BarChart3, Check, Code2, Copy, GitCompare, Network } from 'lucide-react';

type Block =
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'code'; lang: string; code: string }
  | { kind: 'diff'; code: string }
  | { kind: 'mermaid'; code: string }
  | { kind: 'chart'; title?: string; data: Array<{ label: string; value: number }> }
  | { kind: 'table'; headers: string[]; rows: string[][] };

function parseTableCells(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((c) => c.trim());
}

function isSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|') && !trimmed.includes('-')) return false;
  return /^\|?(\s*:?-{3,}:?\s*\|)+\s*$/.test(trimmed.endsWith('|') ? trimmed : `${trimmed}|`);
}

function parseRichBlocks(content: string): Block[] {
  const lines = content.split(/\r?\n/);
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (trimmed === '') {
      i += 1;
      continue;
    }

    // Fenced code blocks
    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim().toLowerCase();
      const bodyLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        bodyLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length && lines[i].trim().startsWith('```')) {
        i += 1;
      }
      const code = bodyLines.join('\n');
      if (lang === 'diff') {
        blocks.push({ kind: 'diff', code });
      } else if (lang === 'mermaid') {
        blocks.push({ kind: 'mermaid', code });
      } else if (lang === 'chart') {
        try {
          const parsed = JSON.parse(code) as {
            title?: unknown;
            data?: Array<{ label?: unknown; value?: unknown }>;
          };
          if (Array.isArray(parsed.data) && parsed.data.length > 0) {
            const validData = parsed.data
              .filter(
                (item) =>
                  typeof item.label === 'string' &&
                  typeof item.value === 'number' &&
                  Number.isFinite(item.value),
              )
              .map((item) => ({
                label: String(item.label),
                value: Number(item.value),
              }));
            if (validData.length > 0) {
              blocks.push({
                kind: 'chart',
                title: typeof parsed.title === 'string' ? parsed.title : undefined,
                data: validData,
              });
              continue;
            }
          }
        } catch {
          // Fallback to regular code card
        }
        blocks.push({ kind: 'code', lang: 'chart', code });
      } else {
        blocks.push({ kind: 'code', lang: lang || 'text', code });
      }
      continue;
    }

    // Markdown tables
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      isSeparatorLine(lines[i + 1])
    ) {
      const headers = parseTableCells(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim() !== '') {
        rows.push(parseTableCells(lines[i]));
        i += 1;
      }
      blocks.push({ kind: 'table', headers, rows });
      continue;
    }

    // ATX headings
    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      blocks.push({
        kind: 'heading',
        level: headingMatch[1].length,
        text: headingMatch[2],
      });
      i += 1;
      continue;
    }

    // Paragraph lines until blank / special block
    const paraLines: string[] = [line];
    i += 1;
    while (i < lines.length) {
      const next = lines[i].trim();
      if (
        next === '' ||
        next.startsWith('```') ||
        /^#{1,3}\s+/.test(next) ||
        (next.includes('|') && i + 1 < lines.length && isSeparatorLine(lines[i + 1]))
      ) {
        break;
      }
      paraLines.push(lines[i]);
      i += 1;
    }
    blocks.push({ kind: 'paragraph', text: paraLines.join('\n') });
  }

  return blocks;
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard?.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
      className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[10px]"
      style={{ color: 'var(--mo-fg-muted)' }}
    >
      {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
      {copied ? 'Copied' : 'Copy'}
    </button>
  );
}

export function RichAnswerCard({ content }: { content: string }) {
  const blocks = useMemo(() => parseRichBlocks(content), [content]);

  if (blocks.length === 0) {
    return <div className="whitespace-pre-wrap">{content}</div>;
  }

  return (
    <div className="space-y-2.5">
      {blocks.map((block, idx) => {
        if (block.kind === 'heading') {
          const sizeClass =
            block.level === 1 ? 'text-sm font-bold' : block.level === 2 ? 'text-xs font-bold' : 'text-xs font-semibold';
          return (
            <div key={idx} className={sizeClass} style={{ color: 'var(--mo-fg-primary)' }}>
              {block.text}
            </div>
          );
        }

        if (block.kind === 'paragraph') {
          return (
            <div key={idx} className="whitespace-pre-wrap leading-relaxed">
              {block.text}
            </div>
          );
        }

        if (block.kind === 'table') {
          return (
            <div
              key={idx}
              className="overflow-x-auto rounded-lg border"
              style={{ borderColor: 'var(--mo-border-default)' }}
            >
              <table className="w-full border-collapse text-left text-[11px]">
                <thead style={{ backgroundColor: 'var(--mo-bg-elevated)' }}>
                  <tr>
                    {block.headers.map((h, hIdx) => (
                      <th
                        key={hIdx}
                        className="border-b px-2.5 py-1.5 font-semibold"
                        style={{ borderColor: 'var(--mo-border-default)' }}
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {block.rows.map((row, rIdx) => (
                    <tr key={rIdx} className="border-b last:border-b-0" style={{ borderColor: 'var(--mo-border-default)' }}>
                      {block.headers.map((_, cIdx) => (
                        <td key={cIdx} className="px-2.5 py-1.5">
                          {row[cIdx] ?? ''}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }

        if (block.kind === 'diff') {
          return (
            <div
              key={idx}
              className="overflow-hidden rounded-lg border font-mono text-[11px]"
              style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-elevated)' }}
            >
              <div
                className="flex items-center justify-between border-b px-2.5 py-1 text-[10px]"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
              >
                <span className="inline-flex items-center gap-1">
                  <GitCompare className="h-3 w-3 text-amber-400" />
                  Unified Diff
                </span>
                <CopyButton text={block.code} />
              </div>
              <pre className="overflow-x-auto p-2.5 leading-5">
                {block.code.split(/\r?\n/).map((line, lIdx) => {
                  const color = line.startsWith('+')
                    ? '#4ade80'
                    : line.startsWith('-')
                      ? '#f87171'
                      : line.startsWith('@@')
                        ? '#38bdf8'
                        : 'var(--mo-fg-primary)';
                  return (
                    <div key={lIdx} style={{ color }}>
                      {line}
                    </div>
                  );
                })}
              </pre>
            </div>
          );
        }

        if (block.kind === 'mermaid') {
          return (
            <div
              key={idx}
              className="overflow-hidden rounded-lg border"
              style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-elevated)' }}
            >
              <div
                className="flex items-center justify-between border-b px-2.5 py-1 text-[10px]"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
              >
                <span className="inline-flex items-center gap-1">
                  <Network className="h-3 w-3 text-violet-400" />
                  Mermaid Diagram
                </span>
                <CopyButton text={block.code} />
              </div>
              <pre className="overflow-x-auto p-2.5 font-mono text-[11px]">{block.code}</pre>
            </div>
          );
        }

        if (block.kind === 'chart') {
          const maxVal = Math.max(1, ...block.data.map((d) => Math.abs(d.value)));
          return (
            <div
              key={idx}
              className="rounded-lg border p-3"
              style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-elevated)' }}
            >
              <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold">
                <BarChart3 className="h-3.5 w-3.5" style={{ color: 'var(--mo-accent-primary)' }} />
                <span>{block.title ?? 'Chart'}</span>
              </div>
              <svg
                viewBox={`0 0 360 ${block.data.length * 24 + 8}`}
                className="w-full"
                role="img"
                aria-label={block.title ?? 'Bar chart'}
              >
                {block.data.map((item, dIdx) => {
                  const y = dIdx * 24 + 4;
                  const barWidth = Math.max(2, (Math.abs(item.value) / maxVal) * 190);
                  return (
                    <g key={dIdx}>
                      <text x={2} y={y + 13} fill="currentColor" fontSize="10">
                        {item.label.slice(0, 16)}
                      </text>
                      <rect
                        x={110}
                        y={y + 3}
                        width={barWidth}
                        height={12}
                        rx={3}
                        fill="var(--mo-accent-primary)"
                      />
                      <text x={116 + barWidth} y={y + 13} fill="currentColor" fontSize="10">
                        {item.value}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          );
        }

        return (
          <div
            key={idx}
            className="overflow-hidden rounded-lg border"
            style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-elevated)' }}
          >
            <div
              className="flex items-center justify-between border-b px-2.5 py-1 text-[10px]"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
            >
              <span className="inline-flex items-center gap-1 font-mono">
                <Code2 className="h-3 w-3" />
                {block.lang}
              </span>
              <CopyButton text={block.code} />
            </div>
            <pre className="overflow-x-auto p-2.5 font-mono text-[11px]">
              <code>{block.code}</code>
            </pre>
          </div>
        );
      })}
    </div>
  );
}
