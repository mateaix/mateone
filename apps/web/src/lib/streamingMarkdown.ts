/**
 * Streaming Markdown utilities:
 * 1. repairStreamingMarkdown: auto-closes open fences, display math, inline code,
 *    emphasis markers, and partial trailing links so incomplete tokens never flicker.
 * 2. splitStreamingMarkdownChunks: freezes completed top-level Markdown blocks into
 *    immutable chunks so ReactMarkdown only re-parses the active trailing block.
 */

interface FenceState {
  char: '`' | '~';
  len: number;
}

function updateFenceState(line: string, current: FenceState | null): FenceState | null {
  const trimmed = line.trimStart();
  if (!current) {
    const openMatch = /^(`{3,}|~{3,})/.exec(trimmed);
    if (openMatch?.[1]) {
      const fence = openMatch[1];
      const char = fence[0] as '`' | '~';
      // Backtick info strings cannot contain another backtick (CommonMark rule)
      if (char === '`' && trimmed.slice(fence.length).includes('`')) {
        return null;
      }
      return { char, len: fence.length };
    }
    return null;
  }

  const closeMatch = new RegExp(`^(${current.char}{${current.len},})\\s*$`).exec(trimmed);
  if (closeMatch) {
    return null;
  }
  return current;
}

function findUnescapedOutsideInlineCode(line: string, marker: string): number {
  let count = 0;
  let inInlineCode = false;
  for (let i = 0; i < line.length; ) {
    const ch = line[i];
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === '`') {
      inInlineCode = !inInlineCode;
      i += 1;
      continue;
    }
    if (!inInlineCode && line.startsWith(marker, i)) {
      count += 1;
      i += marker.length;
      continue;
    }
    i += 1;
  }
  return count;
}

export function repairStreamingMarkdown(raw: string): string {
  if (!raw) return raw;

  const normalized = raw.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  let fence: FenceState | null = null;
  let inDisplayMath = false;
  let inBracketMath = false;

  for (const line of lines) {
    const nextFence = updateFenceState(line, fence);
    if (!fence && !nextFence) {
      const trimmed = line.trim();
      if (trimmed === '$$' && !inBracketMath) {
        inDisplayMath = !inDisplayMath;
      } else if (!inDisplayMath && trimmed.includes('\\[') && !trimmed.includes('\\]')) {
        inBracketMath = true;
      } else if (inBracketMath && trimmed.includes('\\]')) {
        inBracketMath = false;
      }
    }
    fence = nextFence;
  }

  // Strip dangling incomplete trailing link/image syntax outside code fences:
  // e.g. "See [documentation](https://ex" -> "See documentation"
  let repaired = normalized;
  if (!fence && !inDisplayMath && !inBracketMath) {
    const partialLinkMatch = /(!?)\[([^\]\n]{1,120})\]\(([^)\n]*)$/.exec(repaired);
    if (partialLinkMatch) {
      const prefixIdx = partialLinkMatch.index;
      const isImage = partialLinkMatch[1] === '!';
      const label = partialLinkMatch[2] ?? '';
      repaired = repaired.slice(0, prefixIdx) + (isImage ? '' : label);
    } else {
      const danglingBracket = /\[([^\]\n]{1,120})$/.exec(repaired);
      if (danglingBracket && !danglingBracket[1].startsWith('^')) {
        // Keep short incomplete link text readable without raw '[' jump
        const prevChar = repaired[danglingBracket.index - 1] ?? '';
        if (prevChar !== '!') {
          // leave normal prose brackets intact unless clearly a link start like "[text" at EOL
        }
      }
    }
  }

  if (fence) {
    const closingFence = fence.char.repeat(fence.len);
    if (!repaired.endsWith('\n')) {
      repaired += '\n';
    }
    return `${repaired}${closingFence}`;
  }

  if (inDisplayMath) {
    if (!repaired.endsWith('\n')) {
      repaired += '\n';
    }
    return `${repaired}$$`;
  }

  if (inBracketMath) {
    if (!repaired.endsWith('\n')) {
      repaired += '\n';
    }
    return `${repaired}\\]`;
  }

  // Repair unclosed inline code or bold/strike emphasis on the active trailing line
  const lastNewline = repaired.lastIndexOf('\n');
  const lastLine = lastNewline === -1 ? repaired : repaired.slice(lastNewline + 1);
  if (lastLine.trim().length > 0) {
    let suffix = '';
    // Count unescaped single backticks in the trailing line
    let backtickCount = 0;
    for (let i = 0; i < lastLine.length; i += 1) {
      if (lastLine[i] === '\\') {
        i += 1;
        continue;
      }
      if (lastLine[i] === '`') {
        backtickCount += 1;
      }
    }
    if (backtickCount % 2 === 1) {
      suffix += '`';
    } else {
      if (findUnescapedOutsideInlineCode(lastLine, '**') % 2 === 1) {
        suffix += '**';
      }
      if (findUnescapedOutsideInlineCode(lastLine, '~~') % 2 === 1) {
        suffix += '~~';
      }
    }
    if (suffix) {
      repaired += suffix;
    }
  }

  return repaired;
}

export interface StreamingMarkdownChunks {
  stableChunks: string[];
  activeTail: string;
}

/**
 * Splits Markdown into completed top-level block chunks (`stableChunks`) and a
 * single active trailing block (`activeTail`), never splitting inside fenced
 * code blocks, `$$` math blocks, or Markdown tables/lists separated by single newlines.
 */
export function splitStreamingMarkdownChunks(raw: string): StreamingMarkdownChunks {
  if (!raw) {
    return { stableChunks: [], activeTail: '' };
  }

  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const blocks: string[] = [];
  let currentLines: string[] = [];
  let fence: FenceState | null = null;
  let inDollarMath = false;
  let inBracketMath = false;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    const wasInFence = fence !== null;
    fence = updateFenceState(line, fence);
    if (!wasInFence && fence === null) {
      const trimmed = line.trim();
      if (trimmed === '$$' && !inBracketMath) {
        inDollarMath = !inDollarMath;
      } else if (!inDollarMath && !inBracketMath && trimmed.includes('\\[') && !trimmed.includes('\\]')) {
        inBracketMath = true;
      } else if (inBracketMath && trimmed.includes('\\]')) {
        inBracketMath = false;
      }
    }

    const isBlank = line.trim() === '';
    if (isBlank && fence === null && !inDollarMath && !inBracketMath) {
      // Peek next non-blank line: keep contiguous list/indented continuations together
      // when helpful, otherwise finalize the completed block cleanly.
      if (currentLines.length > 0) {
        blocks.push(currentLines.join('\n'));
        currentLines = [];
      }
    } else {
      currentLines.push(line);
    }
  }

  if (currentLines.length > 0) {
    blocks.push(currentLines.join('\n'));
  }

  if (blocks.length === 0) {
    return { stableChunks: [], activeTail: '' };
  }
  if (blocks.length === 1) {
    return { stableChunks: [], activeTail: blocks[0] ?? '' };
  }

  return {
    stableChunks: blocks.slice(0, -1),
    activeTail: blocks[blocks.length - 1] ?? '',
  };
}

/**
 * Wraps bare `\boxed{...}` and normalizes `\[...\]` / `\(...\)` delimiters into
 * `$` / `$$` outside fenced code blocks, inline code spans, and existing math spans.
 */
function hasBalancedBrackets(body: string): boolean {
  let round = 0;
  let square = 0;
  let curly = 0;
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i];
    if (ch === '\\') {
      i += 1;
      continue;
    }
    if (ch === '(') round += 1;
    else if (ch === ')') round -= 1;
    else if (ch === '[') square += 1;
    else if (ch === ']') square -= 1;
    else if (ch === '{') curly += 1;
    else if (ch === '}') curly -= 1;
    if (round < 0 || square < 0 || curly < 0) return false;
  }
  return round === 0 && square === 0 && curly === 0;
}

function isLikelyFinishedMathExpr(body: string): boolean {
  if (!body || body.includes('\n')) return false;
  if (!hasBalancedBrackets(body)) return false;
  if (/[+\-*/=([,]\s*$/.test(body)) return false;
  // Reject digit-led spans containing any 2+ letter bare word outside \cmd / {...} (e.g. "$10-$20/mo", "$100 (approx $120)")
  const stripped = body.replace(/\\[a-zA-Z]+/g, ' ').replace(/\{[^{}]*\}/g, ' ');
  if (/[A-Za-z\u4e00-\u9fff]{2,}/.test(stripped) && !/\\[a-zA-Z]+|[\^_]/.test(body)) {
    return false;
  }
  return /\\[a-zA-Z]+|[\^_=<>+*/]/.test(body) || (/^\d[\d.,\s]*-\s*\d/.test(body) === false && /-/.test(body));
}

function isLikelyCurrencyOrShellSpan(body: string): boolean {
  if (!body) return true;
  // "$5 for ... $10", "$0.002 到 $0.015", "$10/mo" without TeX commands/subscripts
  if (/^[0-9][0-9.,]*/.test(body)) {
    return !isLikelyFinishedMathExpr(body);
  }
  // Shell variables like "$HOME and $PATH", "$USER_ID"
  if (/^[A-Za-z_][A-Za-z0-9_]*(\s|$)/.test(body) && !/\\[a-zA-Z]+|[\^_=]/.test(body)) {
    const words3Plus = body.match(/[A-Za-z\u4e00-\u9fff]{2,}/g) ?? [];
    if (words3Plus.length >= 2) return true;
  }
  return false;
}

/**
 * Protects single-dollar currency amounts ("$5 ... $10", "$0.002 到 $0.015") and
 * shell variables ("$HOME and $PATH") outside code fences/spans and `$$` display math
 * from being misparsed as inline LaTeX math by remark-math.
 */
export function protectCurrencyAndShellDollars(markdown: string): string {
  if (!markdown || !markdown.includes('$')) return markdown;

  const lines = markdown.split('\n');
  const outLines: string[] = [];
  let fence: FenceState | null = null;
  let inDisplayMath = false;

  for (const line of lines) {
    const wasInFence = fence !== null;
    fence = updateFenceState(line, fence);
    if (wasInFence || fence !== null) {
      outLines.push(line);
      continue;
    }

    let out = '';
    let i = 0;
    let inInlineCode = false;

    while (i < line.length) {
      const ch = line[i];
      if (ch === '\\') {
        out += line.slice(i, i + 2);
        i += 2;
        continue;
      }
      if (ch === '`') {
        inInlineCode = !inInlineCode;
        out += ch;
        i += 1;
        continue;
      }
      if (!inInlineCode && line.startsWith('$$', i)) {
        inDisplayMath = !inDisplayMath;
        out += '$$';
        i += 2;
        continue;
      }
      if (!inInlineCode && !inDisplayMath && ch === '$') {
        const nextCh = line[i + 1] ?? '';
        // Single '$' followed by space is never inline math
        if (!nextCh || /[ \t\r\n]/.test(nextCh)) {
          out += '\\$';
          i += 1;
          continue;
        }
        // Find next unescaped single '$' on this line
        let closeIdx = -1;
        let scanInlineCode = false;
        for (let j = i + 1; j < line.length; j += 1) {
          if (line[j] === '\\') {
            j += 1;
            continue;
          }
          if (line[j] === '`') {
            scanInlineCode = !scanInlineCode;
            continue;
          }
          if (!scanInlineCode && line[j] === '$' && line[j + 1] !== '$') {
            closeIdx = j;
            break;
          }
        }
        if (closeIdx === -1) {
          out += ch;
          i += 1;
          continue;
        }
        const prevBeforeClose = line[closeIdx - 1] ?? '';
        const body = line.slice(i + 1, closeIdx);
        if (/[ \t]/.test(prevBeforeClose) || isLikelyCurrencyOrShellSpan(body)) {
          out += '\\$';
          i += 1;
          continue;
        }
        // Keep genuine math span verbatim
        out += line.slice(i, closeIdx + 1);
        i = closeIdx + 1;
        continue;
      }
      out += ch;
      i += 1;
    }

    outLines.push(out);
  }

  return outLines.join('\n');
}

/**
 * Unwraps replies where the model wrapped an entire prose/SOP/outline document
 * inside a single outer ```markdown or ```md code fence (including unclosed
 * streaming fences and 4-backtick outer fences containing nested code blocks).
 * Leaves multi-block replies, trailing prose, non-markdown fences, and tiny
 * inline Markdown syntax demos untouched.
 */
export function unwrapWholeMarkdownDocumentFence(markdown: string): string {
  if (!markdown || (!markdown.includes('`') && !markdown.includes('~'))) {
    return markdown;
  }

  const lines = markdown.split('\n');
  let firstIdx = -1;
  let lastIdx = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].trim().length > 0) {
      if (firstIdx === -1) firstIdx = i;
      lastIdx = i;
    }
  }
  if (firstIdx === -1) return markdown;

  const firstLine = lines[firstIdx].replace(/\r$/, '');
  const openMatch = /^[ ]{0,3}(`{3,}|~{3,})[ \t]*(?:markdown|md)[ \t]*$/i.exec(firstLine);
  if (!openMatch) return markdown;

  const openFence = openMatch[1];
  const fenceChar = openFence[0];
  const openLen = openFence.length;
  const closeRe = new RegExp(`^[ ]{0,3}${fenceChar}{${openLen},}[ \\t]*$`);

  let closeIdx = -1;
  for (let i = firstIdx + 1; i <= lastIdx; i += 1) {
    const candidate = lines[i].replace(/\r$/, '');
    if (closeRe.test(candidate)) {
      closeIdx = i;
      break;
    }
  }

  if (closeIdx !== -1 && closeIdx < lastIdx) {
    return markdown;
  }

  const innerLines =
    closeIdx === lastIdx
      ? lines.slice(firstIdx + 1, closeIdx)
      : lines.slice(firstIdx + 1, lastIdx + 1);
  if (innerLines.length < 2) return markdown;

  const inner = innerLines.join('\n');
  const hasDocStructure =
    /^#{1,6}[ \t]+\S/m.test(inner) ||
    /^\|.+\|[ \t]*$/m.test(inner) ||
    /^(?:[-*+]|\d+\.)[ \t]+\S/m.test(inner);
  if (!hasDocStructure) return markdown;

  return inner;
}

/**
 * Splits ATX headings glued immediately after sentence-ending punctuation
 * (e.g. "生效。# Title" or "Done.## Summary") outside fenced code blocks,
 * display math blocks, and inline code spans.
 */
export function normalizeInlineMarkdownHeadings(markdown: string): string {
  if (!markdown || !markdown.includes('#')) return markdown;

  const lines = markdown.split('\n');
  const outLines: string[] = [];
  let fence: FenceState | null = null;
  let inDisplayMath = false;

  for (const line of lines) {
    const wasInFence = fence !== null;
    fence = updateFenceState(line, fence);
    if (wasInFence || fence !== null) {
      outLines.push(line);
      continue;
    }

    if (line.trim() === '$$') {
      inDisplayMath = !inDisplayMath;
      outLines.push(line);
      continue;
    }

    if (inDisplayMath || !line.includes('#')) {
      outLines.push(line);
      continue;
    }

    let out = '';
    let i = 0;
    let inInlineCode = false;

    while (i < line.length) {
      const ch = line[i];
      if (ch === '\\') {
        out += line.slice(i, i + 2);
        i += 2;
        continue;
      }
      if (ch === '`') {
        inInlineCode = !inInlineCode;
        out += ch;
        i += 1;
        continue;
      }
      if (!inInlineCode && /[。！？!?；;：:.]/.test(ch)) {
        const rest = line.slice(i + 1);
        const headingMatch = /^(#{1,6}[ \t]+\S)/.exec(rest);
        const isDecimalDot = ch === '.' && i > 0 && /\d/.test(line[i - 1] ?? '');
        if (headingMatch && !isDecimalDot) {
          out += `${ch}\n\n`;
          i += 1;
          continue;
        }
      }
      out += ch;
      i += 1;
    }

    outLines.push(out);
  }

  return outLines.join('\n');
}

export function normalizeBareLatexMath(markdown: string): string {
  if (
    !markdown ||
    (!markdown.includes('\\boxed{') &&
      !markdown.includes('\\[') &&
      !markdown.includes('\\('))
  ) {
    return markdown;
  }

  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const outLines: string[] = [];
  let fence: FenceState | null = null;
  let inDisplayDollarMath = false;
  let inBracketDisplayMath = false;

  for (const line of lines) {
    const wasInFence = fence !== null;
    fence = updateFenceState(line, fence);
    if (wasInFence || fence !== null) {
      outLines.push(line);
      continue;
    }

    if (inBracketDisplayMath) {
      const closeIdx = line.indexOf('\\]');
      if (closeIdx === -1) {
        outLines.push(line);
        continue;
      }
      const before = line.slice(0, closeIdx).trimEnd();
      const after = line.slice(closeIdx + 2);
      if (before.trim().length > 0) {
        outLines.push(before);
      }
      outLines.push('$$');
      outLines.push('');
      inBracketDisplayMath = false;
      if (after.trim().length > 0) {
        outLines.push(normalizeBareLatexMath(after.trimStart()));
      }
      continue;
    }

    let out = '';
    let i = 0;
    let inInlineCode = false;
    let inInlineDollarMath = false;

    while (i < line.length) {
      const ch = line[i];

      // Preserve escaped characters outside math unless converting \[ / \(
      if (ch === '\\' && !inInlineCode && !inDisplayDollarMath && !inInlineDollarMath) {
        if (line.startsWith('\\[', i)) {
          const closeIdx = line.indexOf('\\]', i + 2);
          if (closeIdx !== -1) {
            const inner = line.slice(i + 2, closeIdx).trim();
            out += `\n$$\n${inner}\n$$\n`;
            i = closeIdx + 2;
            continue;
          }
          const trailing = line.slice(i + 2).trimStart();
          if (out.trim().length > 0) {
            outLines.push(out.trimEnd());
            out = '';
          }
          outLines.push('');
          outLines.push('$$');
          if (trailing.length > 0) {
            outLines.push(trailing);
          }
          inBracketDisplayMath = true;
          break;
        }
        if (line.startsWith('\\(', i)) {
          const closeIdx = line.indexOf('\\)', i + 2);
          if (closeIdx !== -1) {
            const inner = line.slice(i + 2, closeIdx).trim();
            out += inner ? `$${inner}$` : '';
            i = closeIdx + 2;
            continue;
          }
        }
        if (line.startsWith('\\boxed{', i)) {
          let depth = 1;
          let j = i + '\\boxed{'.length;
          while (j < line.length && depth > 0) {
            if (line[j] === '\\') {
              j += 2;
              continue;
            }
            if (line[j] === '{') depth += 1;
            else if (line[j] === '}') depth -= 1;
            j += 1;
          }
          if (depth === 0) {
            out += `$${line.slice(i, j)}$`;
            i = j;
            continue;
          }
        }
      }

      if (ch === '\\') {
        out += line.slice(i, i + 2);
        i += 2;
        continue;
      }

      if (ch === '`' && !inDisplayDollarMath && !inInlineDollarMath) {
        inInlineCode = !inInlineCode;
        out += ch;
        i += 1;
        continue;
      }

      if (!inInlineCode) {
        if (line.startsWith('$$', i)) {
          inDisplayDollarMath = !inDisplayDollarMath;
          out += '$$';
          i += 2;
          continue;
        }
        if (ch === '$' && !inDisplayDollarMath) {
          if (inInlineDollarMath) {
            inInlineDollarMath = false;
          } else {
            // Only enter inline math if a closing unescaped $ exists on the line
            // and the opening $ does not look like bare currency "$5.00 "
            const nextCh = line[i + 1] ?? '';
            const afterDigit = /[0-9]/.test(nextCh);
            const closingIdx = line.indexOf('$', i + 1);
            if (closingIdx !== -1 && (!afterDigit || closingIdx - i <= 24)) {
              inInlineDollarMath = true;
            }
          }
          out += ch;
          i += 1;
          continue;
        }
      }

      out += ch;
      i += 1;
    }

    if (!inBracketDisplayMath) {
      outLines.push(out);
    }
  }

  return outLines.join('\n');
}
