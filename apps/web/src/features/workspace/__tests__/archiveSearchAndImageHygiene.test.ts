import { describe, expect, it } from 'vitest';
import {
  canAutoArchiveSession,
  DEFAULT_RESTORE_ARCHIVE_GRACE_MS,
} from '../../../components/sidebarTaskGrouping';
import { formatImageAttachmentPathNote } from '../composerImages';
import { MAX_HIGHLIGHT_MATCHES, splitHighlightSegments } from '../sessionSearch';

describe('archiveSearchAndImageHygiene', () => {
  it('protects archived, pinned, streaming, and recently restored sessions from auto-archive', () => {
    const now = 200_000_000;
    expect(
      canAutoArchiveSession({
        sessionId: 's1',
        status: 'active',
        pinnedIds: new Set(),
        activeStreamingIds: new Set(),
        nowMs: now,
      }),
    ).toBe(true);
    expect(
      canAutoArchiveSession({
        sessionId: 's1',
        status: 'archived',
        pinnedIds: new Set(),
        activeStreamingIds: new Set(),
        nowMs: now,
      }),
    ).toBe(false);
    expect(
      canAutoArchiveSession({
        sessionId: 's1',
        status: 'active',
        pinnedIds: new Set(['s1']),
        activeStreamingIds: new Set(),
        nowMs: now,
      }),
    ).toBe(false);
    expect(
      canAutoArchiveSession({
        sessionId: 's1',
        status: 'active',
        pinnedIds: new Set(),
        activeStreamingIds: new Set(['s1']),
        nowMs: now,
      }),
    ).toBe(false);
    expect(
      canAutoArchiveSession({
        sessionId: 's1',
        status: 'active',
        pinnedIds: new Set(),
        activeStreamingIds: new Set(),
        recentlyRestoredAtMs: now - DEFAULT_RESTORE_ARCHIVE_GRACE_MS + 1000,
        nowMs: now,
      }),
    ).toBe(false);
    expect(
      canAutoArchiveSession({
        sessionId: 's1',
        status: 'active',
        pinnedIds: new Set(),
        activeStreamingIds: new Set(),
        recentlyRestoredAtMs: now - DEFAULT_RESTORE_ARCHIVE_GRACE_MS - 1000,
        nowMs: now,
      }),
    ).toBe(true);
  });

  it('caps highlight segments to avoid DOM explosion on repetitive logs', () => {
    const huge = 'err '.repeat(MAX_HIGHLIGHT_MATCHES + 50);
    const segs = splitHighlightSegments(huge, 'err');
    const matchCount = segs.filter((s) => s.match).length;
    expect(matchCount).toBe(MAX_HIGHLIGHT_MATCHES);
    expect(segs[segs.length - 1]?.match).toBe(false);
  });

  it('sanitizes and formats image attachment path annotations cleanly', () => {
    expect(
      formatImageAttachmentPathNote({
        name: 'screen\nshot.png',
        path: '/tmp/dir\t/screen shot.png',
      }),
    ).toBe('[Image: screen shot.png (/tmp/dir /screen shot.png)]');
    expect(formatImageAttachmentPathNote({ name: 'diagram.png' })).toBe('[Image: diagram.png]');
  });
});
