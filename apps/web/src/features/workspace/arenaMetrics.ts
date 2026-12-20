export interface ArenaSlotMetricInput {
  latencyMs: number | null;
  inputTokens: number;
  outputTokens: number;
  buffer: string;
}

export interface ArenaSlotMetrics {
  tokensPerSec: number | null;
  outputTokens: number;
  charCount: number;
  wordCount: number;
}

export function computeSlotMetrics(slot: ArenaSlotMetricInput): ArenaSlotMetrics {
  const text = slot.buffer ?? '';
  const trimmed = text.trim();
  const charCount = text.length;
  const wordCount = trimmed ? trimmed.split(/\s+/).length : 0;
  const outputTokens = slot.outputTokens > 0 ? slot.outputTokens : 0;
  const tokensPerSec =
    slot.latencyMs != null && slot.latencyMs > 0 && outputTokens > 0
      ? Math.round((outputTokens / (slot.latencyMs / 1000)) * 10) / 10
      : null;

  return {
    tokensPerSec,
    outputTokens,
    charCount,
    wordCount,
  };
}

export interface ArenaSpeedCandidate {
  streaming: boolean;
  error: string | null;
  latencyMs: number | null;
  buffer: string;
}

export function detectFasterSide(
  left: ArenaSpeedCandidate,
  right: ArenaSpeedCandidate,
): 'left' | 'right' | null {
  const leftOk = !left.streaming && !left.error && left.latencyMs != null && Boolean(left.buffer.trim());
  const rightOk = !right.streaming && !right.error && right.latencyMs != null && Boolean(right.buffer.trim());
  if (!leftOk || !rightOk) return null;
  const diff = (left.latencyMs as number) - (right.latencyMs as number);
  if (Math.abs(diff) < 50) return null;
  return diff < 0 ? 'left' : 'right';
}

export interface ArenaDiffLine {
  kind: 'same' | 'left' | 'right';
  text: string;
}

export interface ArenaDiffResult {
  lines: ArenaDiffLine[];
  similarityPct: number;
  sameCount: number;
  leftOnlyCount: number;
  rightOnlyCount: number;
  truncated: boolean;
}

const MAX_LCS_LINES = 400;

export function computeLineDiff(leftText: string, rightText: string): ArenaDiffResult {
  const rawLeft = (leftText ?? '').replace(/\r\n/g, '\n').split('\n');
  const rawRight = (rightText ?? '').replace(/\r\n/g, '\n').split('\n');
  const normLeft = rawLeft.length === 1 && rawLeft[0] === '' ? [] : rawLeft;
  const normRight = rawRight.length === 1 && rawRight[0] === '' ? [] : rawRight;

  if (normLeft.length === 0 && normRight.length === 0) {
    return { lines: [], similarityPct: 100, sameCount: 0, leftOnlyCount: 0, rightOnlyCount: 0, truncated: false };
  }

  const truncated = normLeft.length > MAX_LCS_LINES || normRight.length > MAX_LCS_LINES;
  const a = truncated ? normLeft.slice(0, MAX_LCS_LINES) : normLeft;
  const b = truncated ? normRight.slice(0, MAX_LCS_LINES) : normRight;
  const m = a.length;
  const n = b.length;

  // Compute LCS table via compact Int32Array rows for fast bounded diffing.
  const stride = n + 1;
  const dp = new Int32Array((m + 1) * stride);
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i * stride + j] = dp[(i + 1) * stride + (j + 1)] + 1;
      } else {
        const down = dp[(i + 1) * stride + j];
        const right = dp[i * stride + (j + 1)];
        dp[i * stride + j] = down >= right ? down : right;
      }
    }
  }

  const lines: ArenaDiffLine[] = [];
  let i = 0;
  let j = 0;
  let sameCount = 0;
  let leftOnlyCount = 0;
  let rightOnlyCount = 0;

  while (i < m && j < n) {
    if (a[i] === b[j]) {
      lines.push({ kind: 'same', text: a[i] });
      sameCount += 1;
      i += 1;
      j += 1;
    } else if (dp[(i + 1) * stride + j] >= dp[i * stride + (j + 1)]) {
      lines.push({ kind: 'left', text: a[i] });
      leftOnlyCount += 1;
      i += 1;
    } else {
      lines.push({ kind: 'right', text: b[j] });
      rightOnlyCount += 1;
      j += 1;
    }
  }
  while (i < m) {
    lines.push({ kind: 'left', text: a[i] });
    leftOnlyCount += 1;
    i += 1;
  }
  while (j < n) {
    lines.push({ kind: 'right', text: b[j] });
    rightOnlyCount += 1;
    j += 1;
  }

  const denom = Math.max(m, n);
  const similarityPct = denom === 0 ? 100 : Math.round((sameCount / denom) * 100);

  return {
    lines,
    similarityPct,
    sameCount,
    leftOnlyCount,
    rightOnlyCount,
    truncated,
  };
}
