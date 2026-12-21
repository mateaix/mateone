const MAX_PROCESS_NOTES = 20;
const MAX_NOTE_LENGTH = 2000;

export interface TurnDeliveryResult {
  finalContent: string;
  processNotes: string[];
}

export interface TurnNarrationTracker {
  pushDelta: (delta: string) => void;
  markToolCall: () => void;
  resolveFinalDelivery: (fallbackFinalText: string) => TurnDeliveryResult;
}

export function createTurnNarrationTracker(): TurnNarrationTracker {
  let currentSegment = '';
  const processNotes: string[] = [];
  let sawDelta = false;
  let sawTool = false;

  return {
    pushDelta(delta: string) {
      if (!delta) return;
      sawDelta = true;
      currentSegment += delta;
    },
    markToolCall() {
      sawTool = true;
      const trimmed = currentSegment.trim();
      if (trimmed && processNotes.length < MAX_PROCESS_NOTES) {
        processNotes.push(trimmed.slice(0, MAX_NOTE_LENGTH));
      }
      currentSegment = '';
    },
    resolveFinalDelivery(fallbackFinalText: string): TurnDeliveryResult {
      if (!sawDelta) {
        return { finalContent: fallbackFinalText, processNotes: [] };
      }
      if (!sawTool || processNotes.length === 0) {
        return { finalContent: currentSegment || fallbackFinalText, processNotes: [] };
      }
      const trailing = currentSegment.trim();
      if (trailing.length > 0) {
        return { finalContent: trailing, processNotes: [...processNotes] };
      }
      return {
        finalContent: processNotes.join('\n\n') || fallbackFinalText,
        processNotes: [],
      };
    },
  };
}

export function parseProcessNotes(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    out.push(trimmed.slice(0, MAX_NOTE_LENGTH));
    if (out.length >= MAX_PROCESS_NOTES) break;
  }
  return out;
}
