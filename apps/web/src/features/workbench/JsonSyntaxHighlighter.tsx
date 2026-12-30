import { useMemo } from 'react';

export type JsonTokenKind =
  | 'key'
  | 'string'
  | 'number'
  | 'boolean'
  | 'null'
  | 'punctuation'
  | 'plain';

export interface JsonToken {
  kind: JsonTokenKind;
  text: string;
}

const TOKEN_CLASS: Record<JsonTokenKind, string> = {
  key: 'font-medium text-sky-700 dark:text-sky-300',
  string: 'text-emerald-700 dark:text-emerald-300',
  number: 'text-amber-700 dark:text-amber-300',
  boolean: 'font-medium text-violet-700 dark:text-violet-300',
  null: 'italic text-rose-600 dark:text-rose-400',
  punctuation: 'text-slate-500 dark:text-slate-400',
  plain: '',
};

/**
 * Single-pass linear tokenizer for pretty-printed or single-line JSON.
 * Handles escaped quotes, colons inside string values, negative/scientific numbers,
 * booleans, null, and structural punctuation without regex backtracking.
 */
export function tokenizeJsonLine(line: string): JsonToken[] {
  const tokens: JsonToken[] = [];
  const n = line.length;
  let i = 0;

  while (i < n) {
    const ch = line[i];

    // Whitespace run
    if (ch === ' ' || ch === '\t' || ch === '\r') {
      let j = i + 1;
      while (j < n && (line[j] === ' ' || line[j] === '\t' || line[j] === '\r')) j += 1;
      tokens.push({ kind: 'plain', text: line.slice(i, j) });
      i = j;
      continue;
    }

    // String (distinguish object key when followed by optional whitespace + ':')
    if (ch === '"') {
      let j = i + 1;
      let escaped = false;
      while (j < n) {
        const c = line[j];
        if (escaped) {
          escaped = false;
        } else if (c === '\\') {
          escaped = true;
        } else if (c === '"') {
          j += 1;
          break;
        }
        j += 1;
      }
      let k = j;
      while (k < n && (line[k] === ' ' || line[k] === '\t')) k += 1;
      const isKey = k < n && line[k] === ':';
      tokens.push({ kind: isKey ? 'key' : 'string', text: line.slice(i, j) });
      i = j;
      continue;
    }

    // Structural punctuation
    if (ch === '{' || ch === '}' || ch === '[' || ch === ']' || ch === ':' || ch === ',') {
      tokens.push({ kind: 'punctuation', text: ch });
      i += 1;
      continue;
    }

    // Number (int, float, negative, exponent)
    if (ch === '-' || (ch >= '0' && ch <= '9')) {
      let j = i + 1;
      while (j < n && /[0-9.eE+-]/.test(line[j])) j += 1;
      const seg = line.slice(i, j);
      if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(seg)) {
        tokens.push({ kind: 'number', text: seg });
      } else {
        tokens.push({ kind: 'plain', text: seg });
      }
      i = j;
      continue;
    }

    // Keywords: true / false / null
    if (line.startsWith('true', i) && !/[a-zA-Z0-9_]/.test(line[i + 4] ?? '')) {
      tokens.push({ kind: 'boolean', text: 'true' });
      i += 4;
      continue;
    }
    if (line.startsWith('false', i) && !/[a-zA-Z0-9_]/.test(line[i + 5] ?? '')) {
      tokens.push({ kind: 'boolean', text: 'false' });
      i += 5;
      continue;
    }
    if (line.startsWith('null', i) && !/[a-zA-Z0-9_]/.test(line[i + 4] ?? '')) {
      tokens.push({ kind: 'null', text: 'null' });
      i += 4;
      continue;
    }

    // Fallback plain character
    let j = i + 1;
    while (
      j < n &&
      !' \t\r"{}[]:,-0123456789tfn'.includes(line[j])
    ) {
      j += 1;
    }
    tokens.push({ kind: 'plain', text: line.slice(i, j) });
    i = j;
  }

  return tokens;
}

export interface JsonSyntaxHighlighterProps {
  code: string;
  wrapLines?: boolean;
  maxHighlightBytes?: number;
  onSelectionChange?: (text: string) => void;
  className?: string;
}

export function JsonSyntaxHighlighter({
  code,
  wrapLines = false,
  maxHighlightBytes = 200_000,
  onSelectionChange,
  className = '',
}: JsonSyntaxHighlighterProps) {
  const tooLarge = code.length > maxHighlightBytes;

  const lines = useMemo(() => {
    if (tooLarge) return [];
    return code.split('\n').map((raw) => tokenizeJsonLine(raw));
  }, [code, tooLarge]);

  const handleSelect = () => {
    if (!onSelectionChange) return;
    onSelectionChange(window.getSelection()?.toString() ?? '');
  };

  if (tooLarge) {
    return (
      <div
        data-testid="json-syntax-highlighter"
        className={`relative overflow-auto rounded-lg border font-mono text-[11px] leading-5 ${className}`}
        style={{
          borderColor: 'var(--mo-border-default)',
          backgroundColor: 'var(--mo-bg-canvas)',
          color: 'var(--mo-fg-primary)',
        }}
      >
        <div
          className="sticky top-0 flex items-center justify-end border-b px-3 py-1 text-[10px]"
          style={{
            borderColor: 'var(--mo-border-default)',
            backgroundColor: 'var(--mo-bg-surface)',
            color: 'var(--mo-fg-muted)',
          }}
        >
          超大 JSON · 纯文本渲染
        </div>
        <pre
          onMouseUp={handleSelect}
          onKeyUp={handleSelect}
          className={`p-3 ${wrapLines ? 'whitespace-pre-wrap break-all' : 'whitespace-pre'}`}
        >
          {code}
        </pre>
      </div>
    );
  }

  const gutterWidthCh = Math.max(2, String(lines.length).length);

  return (
    <div
      data-testid="json-syntax-highlighter"
      onMouseUp={handleSelect}
      onKeyUp={handleSelect}
      className={`overflow-auto rounded-lg border py-2 font-mono text-[11px] leading-[1.65] ${className}`}
      style={{
        borderColor: 'var(--mo-border-default)',
        backgroundColor: 'var(--mo-bg-canvas)',
        color: 'var(--mo-fg-primary)',
      }}
    >
      <div className="min-w-fit">
        {lines.map((tokens, idx) => (
          <div key={idx} className="flex px-3 hover:bg-[var(--mo-bg-hover)]/45">
            <span
              aria-hidden="true"
              className="mr-3 shrink-0 select-none text-right tabular-nums opacity-40"
              style={{ width: `${gutterWidthCh}ch`, color: 'var(--mo-fg-muted)' }}
            >
              {idx + 1}
            </span>
            <span className={wrapLines ? 'min-w-0 flex-1 whitespace-pre-wrap break-all' : 'whitespace-pre'}>
              {tokens.length === 0 ? (
                ' '
              ) : (
                tokens.map((tok, ti) => (
                  <span key={ti} className={TOKEN_CLASS[tok.kind]}>
                    {tok.text}
                  </span>
                ))
              )}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
