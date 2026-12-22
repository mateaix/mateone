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

function extractSimilarityTokens(raw: string): Set<string> {
  const cleaned = (raw ?? '')
    .replace(/\*\*|__|~~|`|#|>|\[|\]|\([^)]*\)/g, ' ')
    .toLowerCase();
  const tokens = new Set<string>();
  const asciiMatches = cleaned.match(/[a-z0-9_]{2,}/g);
  if (asciiMatches) {
    for (const w of asciiMatches) tokens.add(w);
  }
  const cjkRuns = cleaned.match(/[\u4e00-\u9fff]+/g);
  if (cjkRuns) {
    for (const run of cjkRuns) {
      if (run.length === 1) {
        tokens.add(run);
      } else {
        for (let i = 0; i < run.length - 1; i += 1) {
          tokens.add(run.slice(i, i + 2));
        }
      }
    }
  }
  return tokens;
}

export function computeTextOverlapSimilarityPct(leftText: string, rightText: string): number {
  const aTrim = (leftText ?? '').trim();
  const bTrim = (rightText ?? '').trim();
  if (!aTrim && !bTrim) return 100;
  if (!aTrim || !bTrim) return 0;
  const setA = extractSimilarityTokens(aTrim);
  const setB = extractSimilarityTokens(bTrim);
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const tok of setA) {
    if (setB.has(tok)) intersection += 1;
  }
  return Math.min(100, Math.max(0, Math.round(((2 * intersection) / (setA.size + setB.size)) * 100)));
}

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
  const lineSim = denom === 0 ? 100 : Math.round((sameCount / denom) * 100);
  const similarityPct =
    normLeft.length > 0 && normRight.length > 0
      ? Math.max(lineSim, computeTextOverlapSimilarityPct(leftText, rightText))
      : lineSim;

  return {
    lines,
    similarityPct,
    sameCount,
    leftOnlyCount,
    rightOnlyCount,
    truncated,
  };
}

export function formatSlotCost(
  costUsdMicros?: number | null,
  engine?: string,
  freeLabel = 'Free',
): string | null {
  if (typeof costUsdMicros === 'number' && costUsdMicros > 0) {
    const usd = costUsdMicros / 1_000_000;
    if (usd < 0.0001) return '<$0.0001';
    if (usd < 0.01) return `$${usd.toFixed(4)}`;
    return `$${usd.toFixed(3)}`;
  }
  const eng = (engine ?? '').toLowerCase();
  if (eng.includes('ollama') || eng.includes('lmstudio') || eng.includes('lm-studio') || eng.includes('llama')) {
    return freeLabel;
  }
  return null;
}

export interface ArenaMarkdownReportSlot {
  label: string;
  buffer: string;
  latencyMs: number | null;
  inputTokens: number;
  outputTokens: number;
  costUsdMicros?: number | null;
  engine?: string;
}

export interface ArenaMarkdownReportInput {
  prompt: string;
  left: ArenaMarkdownReportSlot;
  right: ArenaMarkdownReportSlot;
  blindMode?: boolean;
  blindLabelA?: string;
  blindLabelB?: string;
  verdictLabel?: string;
  verdictText?: string;
  freeLabel?: string;
}

export function buildArenaMarkdownReport(input: ArenaMarkdownReportInput): string {
  const {
    prompt,
    left,
    right,
    blindMode = false,
    blindLabelA = 'Model A',
    blindLabelB = 'Model B',
    verdictLabel = 'Judge Consensus',
    verdictText,
    freeLabel = 'Free',
  } = input;

  const labelA = blindMode ? blindLabelA : left.label;
  const labelB = blindMode ? blindLabelB : right.label;
  const metricsA = computeSlotMetrics(left);
  const metricsB = computeSlotMetrics(right);
  const diff = computeLineDiff(left.buffer, right.buffer);

  const fmtLatency = (ms: number | null) => (ms != null ? `${ms} ms` : '-');
  const fmtTokens = (out: number) => (out > 0 ? `${out}` : '-');
  const fmtSpeed = (tps: number | null) => (tps != null ? `${tps} tok/s` : '-');
  const fmtCost = (slot: ArenaMarkdownReportSlot) =>
    formatSlotCost(slot.costUsdMicros, slot.engine, freeLabel) ?? '-';

  const lines: string[] = [
    '# MateOne PK Comparison Report',
    '',
    '## Prompt',
    prompt.trim() || '(empty)',
    '',
    '## Summary',
    '| Model | Latency | Output Tokens | Speed | Cost |',
    '| --- | --- | --- | --- | --- |',
    `| A · ${labelA.replace(/\|/g, '\\|')} | ${fmtLatency(left.latencyMs)} | ${fmtTokens(metricsA.outputTokens)} | ${fmtSpeed(metricsA.tokensPerSec)} | ${fmtCost(left)} |`,
    `| B · ${labelB.replace(/\|/g, '\\|')} | ${fmtLatency(right.latencyMs)} | ${fmtTokens(metricsB.outputTokens)} | ${fmtSpeed(metricsB.tokensPerSec)} | ${fmtCost(right)} |`,
    '',
    `- Line similarity: **${diff.similarityPct}%** (${diff.sameCount} identical, ${diff.leftOnlyCount} A-only, ${diff.rightOnlyCount} B-only)`,
    '',
    `## A · ${labelA}`,
    left.buffer.trim() || '(empty)',
    '',
    `## B · ${labelB}`,
    right.buffer.trim() || '(empty)',
  ];

  if (verdictText && verdictText.trim()) {
    lines.push('', `## ${verdictLabel}`, verdictText.trim());
  }

  return lines.join('\n');
}

export type PkPresetId = 'local-vs-cloud' | 'model-vs-cli' | 'cli-vs-cli';

export interface PkPresetMatchup {
  id: PkPresetId;
  left: string;
  right: string;
}

export function buildPkPresetMatchups(
  options: Array<{ value: string; label: string }>,
): PkPresetMatchup[] {
  const usable = options.filter((o) => o.value && o.value !== 'auto');
  const cliOptions = usable.filter((o) => o.value.startsWith('cli::'));
  const nonCliOptions = usable.filter((o) => !o.value.startsWith('cli::'));
  const localOptions = usable.filter((o) => o.value.startsWith('local::'));
  const cloudOrCustom = usable.filter(
    (o) => o.value.startsWith('cloud::') || o.value.startsWith('custom::'),
  );

  const presets: PkPresetMatchup[] = [];
  const seen = new Set<string>();
  const pushUnique = (id: PkPresetId, left?: string, right?: string) => {
    if (!left || !right || left === right) return;
    const key = `${left}__${right}`;
    if (seen.has(key)) return;
    seen.add(key);
    presets.push({ id, left, right });
  };

  if (localOptions.length > 0) {
    const preferredLocal =
      localOptions.find((o) => !o.label.toLowerCase().includes('magpie') && !o.value.toLowerCase().includes('magpie')) ??
      localOptions[0];
    const remotePeer =
      cloudOrCustom[0] ??
      localOptions.find((o) => o.value !== preferredLocal.value);
    pushUnique('local-vs-cloud', preferredLocal.value, remotePeer?.value);
  }

  if (nonCliOptions.length > 0 && cliOptions.length > 0) {
    pushUnique('model-vs-cli', nonCliOptions[0].value, cliOptions[0].value);
  }

  if (cliOptions.length >= 2) {
    pushUnique('cli-vs-cli', cliOptions[0].value, cliOptions[1].value);
  }

  return presets;
}

export interface ArenaComparisonSummary {
  fasterSide: 'left' | 'right' | null;
  latencyDeltaMs: number | null;
  speedRatio: number | null;
  similarityPct: number;
  leftTokens: number;
  rightTokens: number;
}

export function buildArenaComparisonSummary(
  left: ArenaSpeedCandidate & ArenaSlotMetricInput,
  right: ArenaSpeedCandidate & ArenaSlotMetricInput,
): ArenaComparisonSummary {
  const fasterSide = detectFasterSide(left, right);
  const bothTimed =
    !left.streaming &&
    !right.streaming &&
    !left.error &&
    !right.error &&
    left.latencyMs != null &&
    left.latencyMs > 0 &&
    right.latencyMs != null &&
    right.latencyMs > 0;
  const latencyDeltaMs = bothTimed
    ? Math.abs((left.latencyMs as number) - (right.latencyMs as number))
    : null;
  const rawRatio = bothTimed
    ? Math.max(left.latencyMs as number, right.latencyMs as number) /
      Math.max(1, Math.min(left.latencyMs as number, right.latencyMs as number))
    : null;
  const speedRatio =
    rawRatio != null && rawRatio >= 1.15 ? Math.round(rawRatio * 10) / 10 : null;
  const diff = computeLineDiff(left.buffer, right.buffer);

  return {
    fasterSide,
    latencyDeltaMs,
    speedRatio,
    similarityPct: diff.similarityPct,
    leftTokens: left.outputTokens > 0 ? left.outputTokens : 0,
    rightTokens: right.outputTokens > 0 ? right.outputTokens : 0,
  };
}
