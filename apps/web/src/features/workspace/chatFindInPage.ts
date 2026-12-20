const FIND_MATCH_HIGHLIGHT = 'mo-find-match';
const FIND_ACTIVE_HIGHLIGHT = 'mo-find-active';

export function findTextOffsetsInString(text: string, query: string): Array<[number, number]> {
  const needle = query.trim().toLowerCase();
  if (!text || !needle) return [];
  const haystack = text.toLowerCase();
  const matches: Array<[number, number]> = [];
  let cursor = 0;
  while (cursor <= haystack.length - needle.length) {
    const idx = haystack.indexOf(needle, cursor);
    if (idx === -1) break;
    matches.push([idx, idx + needle.length]);
    cursor = idx + needle.length;
  }
  return matches;
}

function shouldSkipTextNode(node: Node): boolean {
  const el = node.parentElement;
  if (!el) return true;
  if (el.closest('[data-find-bar="1"]')) return true;
  const tag = el.tagName;
  if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'NOSCRIPT') {
    return true;
  }
  return false;
}

export function collectContainerTextRanges(container: HTMLElement, query: string): Range[] {
  const trimmed = query.trim();
  if (!trimmed || typeof document === 'undefined') return [];
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  const ranges: Range[] = [];
  let current = walker.nextNode();
  while (current) {
    if (!shouldSkipTextNode(current)) {
      const value = current.nodeValue ?? '';
      const offsets = findTextOffsetsInString(value, trimmed);
      for (const [start, end] of offsets) {
        try {
          const range = document.createRange();
          range.setStart(current, start);
          range.setEnd(current, end);
          ranges.push(range);
        } catch {
          // ignore invalid range bounds
        }
      }
    }
    current = walker.nextNode();
  }
  return ranges;
}

type HighlightLike = {
  priority?: number;
  add: (range: Range) => void;
};

type CssHighlightsApi = {
  set: (name: string, highlight: HighlightLike) => void;
  delete: (name: string) => void;
};

function getHighlightRegistry(): { registry: CssHighlightsApi; HighlightCtor: new () => HighlightLike } | null {
  if (typeof CSS === 'undefined' || typeof globalThis === 'undefined') return null;
  const cssAny = CSS as unknown as { highlights?: CssHighlightsApi };
  const highlightCtor = (globalThis as unknown as { Highlight?: new () => HighlightLike }).Highlight;
  if (!cssAny.highlights || typeof highlightCtor !== 'function') return null;
  return { registry: cssAny.highlights, HighlightCtor: highlightCtor };
}

export function clearActiveMsgMarker(): void {
  if (typeof document === 'undefined') return;
  document.querySelectorAll('[data-find-active-msg="1"]').forEach((el) => {
    el.removeAttribute('data-find-active-msg');
  });
}

export function applyChatFindHighlights(ranges: Range[], activeIndex: number): () => void {
  const api = getHighlightRegistry();
  clearActiveMsgMarker();

  if (api) {
    api.registry.delete(FIND_MATCH_HIGHLIGHT);
    api.registry.delete(FIND_ACTIVE_HIGHLIGHT);
    if (ranges.length > 0) {
      const all = new api.HighlightCtor();
      for (const r of ranges) all.add(r);
      api.registry.set(FIND_MATCH_HIGHLIGHT, all);
      const activeRange = ranges[activeIndex];
      if (activeRange) {
        const active = new api.HighlightCtor();
        active.priority = 1;
        active.add(activeRange);
        api.registry.set(FIND_ACTIVE_HIGHLIGHT, active);
      }
    }
  }

  const activeRange = ranges[activeIndex];
  const anchorEl = activeRange?.startContainer.parentElement?.closest('[data-msg-id]');
  if (anchorEl instanceof HTMLElement) {
    anchorEl.setAttribute('data-find-active-msg', '1');
  }

  return () => {
    clearActiveMsgMarker();
    if (api) {
      api.registry.delete(FIND_MATCH_HIGHLIGHT);
      api.registry.delete(FIND_ACTIVE_HIGHLIGHT);
    }
  };
}

export function scrollRangeToCenter(range: Range): void {
  const el =
    range.startContainer instanceof HTMLElement
      ? range.startContainer
      : range.startContainer.parentElement;
  if (el) {
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}
