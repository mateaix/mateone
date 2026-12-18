import { describe, expect, it } from 'vitest';
import {
  formatCompactMatchCount,
  splitHighlightSegments,
} from '../features/workspace/sessionSearch';

describe('sessionSearch helpers', () => {
  it('splits text into highlighted and plain segments case-insensitively', () => {
    const segs = splitHighlightSegments('Fix Database Migration and retry migration', 'Migration');
    expect(segs).toEqual([
      { text: 'Fix Database ', match: false },
      { text: 'Migration', match: true },
      { text: ' and retry ', match: false },
      { text: 'migration', match: true },
    ]);
  });

  it('handles empty queries safely without breaking UTF-8 strings', () => {
    expect(splitHighlightSegments('你好世界', '')).toEqual([{ text: '你好世界', match: false }]);
    expect(splitHighlightSegments('检查索引迁移状态', '索引迁移')).toEqual([
      { text: '检查', match: false },
      { text: '索引迁移', match: true },
      { text: '状态', match: false },
    ]);
  });

  it('formats compact match counts cleanly', () => {
    expect(formatCompactMatchCount(3)).toBe('3');
    expect(formatCompactMatchCount(1250)).toBe('1.3k');
  });
});
