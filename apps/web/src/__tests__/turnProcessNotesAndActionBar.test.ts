import { describe, expect, it } from 'vitest';
import {
  createTurnNarrationTracker,
  parseProcessNotes,
} from '../features/workspace/turnProcessNotes';
import { partitionMessageActionSlots } from '../features/workspace/MessageActionBar';

describe('createTurnNarrationTracker', () => {
  it('folds pre-tool narration into processNotes across multi-tool turns', () => {
    const tracker = createTurnNarrationTracker();
    tracker.pushDelta('先查看 Cargo.toml 确认包信息。');
    tracker.markToolCall();
    tracker.pushDelta('再核对一下入口模块。');
    tracker.markToolCall();
    tracker.pushDelta('包名是 deskdive，版本是 0.4.1。');

    expect(tracker.resolveFinalDelivery('fallback')).toEqual({
      finalContent: '包名是 deskdive，版本是 0.4.1。',
      processNotes: ['先查看 Cargo.toml 确认包信息。', '再核对一下入口模块。'],
    });
  });

  it('keeps full content and empty processNotes when no tools ran', () => {
    const tracker = createTurnNarrationTracker();
    tracker.pushDelta('直接给出答案。');
    expect(tracker.resolveFinalDelivery('fallback')).toEqual({
      finalContent: '直接给出答案。',
      processNotes: [],
    });
  });

  it('never hides output when tools ran without trailing text', () => {
    const tracker = createTurnNarrationTracker();
    tracker.pushDelta('已开始检查项目目录。');
    tracker.markToolCall();
    expect(tracker.resolveFinalDelivery('fallback')).toEqual({
      finalContent: '已开始检查项目目录。',
      processNotes: [],
    });
  });

  it('uses fallbackFinalText when no deltas arrived', () => {
    const tracker = createTurnNarrationTracker();
    expect(tracker.resolveFinalDelivery('final from summary')).toEqual({
      finalContent: 'final from summary',
      processNotes: [],
    });
  });
});

describe('parseProcessNotes', () => {
  it('trims valid strings, drops blanks and non-strings, and caps length/count', () => {
    const raw = [
      '  first note  ',
      '',
      '   ',
      42,
      null,
      'second note',
      ...Array.from({ length: 25 }, (_, i) => `note-${i}`),
    ];
    const parsed = parseProcessNotes(raw);
    expect(parsed.length).toBe(20);
    expect(parsed[0]).toBe('first note');
    expect(parsed[1]).toBe('second note');
  });

  it('returns empty array for non-array inputs', () => {
    expect(parseProcessNotes(undefined)).toEqual([]);
    expect(parseProcessNotes('oops')).toEqual([]);
  });
});

describe('partitionMessageActionSlots', () => {
  it('keeps assistant bar to 3 primary actions and moves secondary actions to overflow', () => {
    const slots = partitionMessageActionSlots({
      role: 'assistant',
      hasEdit: false,
      hasRegenerate: true,
      hasReadAloud: true,
      hasBookmark: true,
      hasShare: true,
      hasFork: true,
      hasStartThread: true,
      hasRewind: false,
      speaking: false,
      bookmarked: false,
    });
    expect(slots.primary).toEqual(['copy', 'quote', 'regenerate']);
    expect(slots.overflow).toEqual(['readAloud', 'bookmark', 'share', 'fork', 'thread']);
    expect(slots.showInlineReadAloud).toBe(false);
    expect(slots.showInlineBookmark).toBe(false);
  });

  it('keeps user bar to 3 primary actions and moves secondary actions to overflow', () => {
    const slots = partitionMessageActionSlots({
      role: 'user',
      hasEdit: true,
      hasRegenerate: false,
      hasReadAloud: false,
      hasBookmark: true,
      hasShare: false,
      hasFork: true,
      hasStartThread: true,
      hasRewind: true,
      speaking: false,
      bookmarked: false,
    });
    expect(slots.primary).toEqual(['copy', 'quote', 'edit']);
    expect(slots.overflow).toEqual(['bookmark', 'fork', 'thread', 'rewind']);
  });

  it('surfaces inline indicators only when active', () => {
    const slots = partitionMessageActionSlots({
      role: 'assistant',
      hasEdit: false,
      hasRegenerate: true,
      hasReadAloud: true,
      hasBookmark: true,
      hasShare: false,
      hasFork: false,
      hasStartThread: false,
      hasRewind: false,
      speaking: true,
      bookmarked: true,
    });
    expect(slots.showInlineReadAloud).toBe(true);
    expect(slots.showInlineBookmark).toBe(true);
  });

  it('hides overflow actions when no secondary handlers exist', () => {
    const slots = partitionMessageActionSlots({
      role: 'assistant',
      hasEdit: false,
      hasRegenerate: false,
      hasReadAloud: false,
      hasBookmark: false,
      hasShare: false,
      hasFork: false,
      hasStartThread: false,
      hasRewind: false,
      speaking: false,
      bookmarked: false,
    });
    expect(slots.primary).toEqual(['copy', 'quote']);
    expect(slots.overflow).toEqual([]);
  });
});
