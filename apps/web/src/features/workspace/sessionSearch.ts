import { getConnectionConfig } from '../../lib/connection';

export interface SessionSearchHit {
  sessionId: string;
  title: string;
  harnessKind: string;
  updatedAt: number;
  matchCount: number;
  snippet?: string | null;
  matchedInTitle: boolean;
}

export interface HighlightSegment {
  text: string;
  match: boolean;
}

export function splitHighlightSegments(text: string, query: string): HighlightSegment[] {
  const needle = query.trim();
  if (!text || !needle) {
    return text ? [{ text, match: false }] : [];
  }
  const lowerText = text.toLowerCase();
  const lowerNeedle = needle.toLowerCase();
  if (!lowerNeedle) return [{ text, match: false }];

  const segments: HighlightSegment[] = [];
  let cursor = 0;

  while (cursor < text.length) {
    const idx = lowerText.indexOf(lowerNeedle, cursor);
    if (idx === -1) {
      segments.push({ text: text.slice(cursor), match: false });
      break;
    }
    if (idx > cursor) {
      segments.push({ text: text.slice(cursor, idx), match: false });
    }
    const end = idx + lowerNeedle.length;
    segments.push({ text: text.slice(idx, end), match: true });
    cursor = end;
  }

  return segments;
}

export function formatCompactMatchCount(count: number): string {
  const safe = Math.max(0, Math.trunc(count));
  if (safe >= 1000) {
    return `${(safe / 1000).toFixed(1)}k`;
  }
  return String(safe);
}

export async function searchLocalSessions(
  query: string,
  limit = 16,
  externalSignal?: AbortSignal,
): Promise<SessionSearchHit[]> {
  const clean = query.trim();
  if (clean.length < 2) return [];
  const cfg = getConnectionConfig();
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) return [];
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch(
      `${cfg.localRuntimeUrl}/v1/local/sessions/search?q=${encodeURIComponent(clean)}&limit=${limit}`,
      { signal: controller.signal },
    );
    if (!res.ok) return [];
    const data = (await res.json()) as { hits?: SessionSearchHit[] };
    return Array.isArray(data.hits) ? data.hits : [];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}
