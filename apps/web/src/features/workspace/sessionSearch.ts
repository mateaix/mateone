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

export const MAX_SEARCH_QUERY_CHARS = 256;
export const MAX_HIGHLIGHT_MATCHES = 200;

export function splitHighlightSegments(text: string, query: string): HighlightSegment[] {
  const needle = query.trim().slice(0, MAX_SEARCH_QUERY_CHARS);
  if (!text || !needle) {
    return text ? [{ text, match: false }] : [];
  }
  const lowerText = text.toLowerCase();
  const lowerNeedle = needle.toLowerCase();
  if (!lowerNeedle) return [{ text, match: false }];

  const segments: HighlightSegment[] = [];
  let cursor = 0;
  let matches = 0;

  while (cursor < text.length) {
    if (matches >= MAX_HIGHLIGHT_MATCHES) {
      segments.push({ text: text.slice(cursor), match: false });
      break;
    }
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
    matches += 1;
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
  const clean = query.trim().slice(0, MAX_SEARCH_QUERY_CHARS);
  if (clean.length < 2) return [];
  const safeLimit = Math.max(1, Math.min(50, Math.trunc(limit) || 16));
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
      `${cfg.localRuntimeUrl}/v1/local/sessions/search?q=${encodeURIComponent(clean)}&limit=${safeLimit}`,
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
