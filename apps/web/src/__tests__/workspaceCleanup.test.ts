import { describe, expect, it } from 'vitest';
import {
  formatBytesCompact,
  selectDefaultSafeCandidateIds,
} from '../features/workspace/WorkspaceCleanupModal';

describe('WorkspaceCleanupModal helpers', () => {
  it('formats byte counts cleanly across units', () => {
    expect(formatBytesCompact(0)).toBe('0 B');
    expect(formatBytesCompact(512)).toBe('512 B');
    expect(formatBytesCompact(2048)).toBe('2.00 KB');
    expect(formatBytesCompact(15 * 1024 * 1024)).toBe('15.0 MB');
  });

  it('preselects only safeDefault cleanup candidates', () => {
    const ids = selectDefaultSafeCandidateIds([
      {
        id: 'cache:.vite',
        path: '/tmp/repo/.vite',
        relativePath: '.vite',
        category: 'cache',
        sizeBytes: 4096,
        fileCount: 3,
        safeDefault: true,
      },
      {
        id: 'wt:.mateone-worktrees/wip',
        path: '/tmp/repo/.mateone-worktrees/wip',
        relativePath: '.mateone-worktrees/wip',
        category: 'worktree',
        sizeBytes: 8192,
        fileCount: 10,
        safeDefault: false,
        warning: 'Worktree has uncommitted changes.',
      },
    ]);
    expect(ids).toEqual(['cache:.vite']);
  });
});
