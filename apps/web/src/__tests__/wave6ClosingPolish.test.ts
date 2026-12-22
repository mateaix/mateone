import { describe, expect, it } from 'vitest';
import { buildCompactedContextDigest } from '../features/workspace/contextCompaction';
import {
  isOneShotCron,
  isOneShotScheduleCompleted,
} from '../features/scheduler/schedulerCronHumanizer';
import { parseUnifiedGitDiff } from '../features/workspace/diffReviewModel';

describe('Wave 6 closing polish', () => {
  describe('buildCompactedContextDigest localization', () => {
    const sampleMsgs = [
      { role: 'user' as const, contentText: 'Review apps/web/src/App.tsx for routing bugs' },
      {
        role: 'assistant' as const,
        contentText: '## Root Cause\nFound race condition in apps/web/src/lib/router.ts.',
      },
    ];

    it('renders localized Chinese headings when locale is zh-CN', () => {
      const digest = buildCompactedContextDigest(sampleMsgs, '保留路由修复细节', 'zh-CN');
      expect(digest).toContain('已汇总轮次：1 条用户消息 / 1 条助手回复');
      expect(digest).toContain('保留重点：保留路由修复细节');
      expect(digest).toContain('核心议题：');
      expect(digest).toContain('涉及文件：');
      expect(digest).toContain('最近一轮对话：');
      expect(digest).toContain('- 用户:');
      expect(digest).toContain('- 助手:');
      expect(digest).not.toContain('Turns summarized:');
      expect(digest).not.toContain('Focus to keep:');
      expect(digest).not.toContain('Key topics:');
      expect(digest).not.toContain('Referenced files:');
      expect(digest).not.toContain('Latest exchange:');
    });

    it('defaults to English headings when no locale argument is passed', () => {
      const digest = buildCompactedContextDigest(sampleMsgs, 'keep router fix details');
      expect(digest).toContain('Turns summarized: 1 user / 1 assistant');
      expect(digest).toContain('Focus to keep: keep router fix details');
      expect(digest).toContain('Key topics:');
      expect(digest).toContain('Referenced files:');
      expect(digest).toContain('Latest exchange:');
      expect(digest).toContain('- User:');
      expect(digest).toContain('- Assistant:');
    });
  });

  describe('one-shot schedule completion helpers', () => {
    const now = Date.UTC(2026, 11, 22, 3, 0, 0);

    it('detects one-shot cron expressions accurately', () => {
      expect(isOneShotCron('38 4 21 12 *')).toBe(true);
      expect(isOneShotCron('0 9 * * *')).toBe(false);
      expect(isOneShotCron('*/15 * * * *')).toBe(false);
      expect(isOneShotCron('0 9 * * 1-5')).toBe(false);
      expect(isOneShotCron('invalid')).toBe(false);
    });

    it('marks completed one-shot schedules wrapped to next year or missing nextRunAt', () => {
      expect(
        isOneShotScheduleCompleted(
          {
            cronExpr: '38 4 21 12 *',
            status: 'active',
            lastRunAt: now - 60_000,
            lastRunStatus: 'succeeded',
            nextRunAt: now + 364 * 86_400_000,
          },
          now,
        ),
      ).toBe(true);

      expect(
        isOneShotScheduleCompleted(
          {
            cronExpr: '38 4 21 12 *',
            status: 'active',
            lastRunAt: now - 60_000,
            lastRunStatus: 'completed',
            nextRunAt: null,
          },
          now,
        ),
      ).toBe(true);

      expect(
        isOneShotScheduleCompleted(
          {
            cronExpr: '38 4 21 12 *',
            status: 'active',
            lastRunAt: null,
            lastRunStatus: null,
            nextRunAt: now + 120_000,
          },
          now,
        ),
      ).toBe(false);

      expect(
        isOneShotScheduleCompleted(
          {
            cronExpr: '0 9 * * *',
            status: 'active',
            lastRunAt: now - 60_000,
            lastRunStatus: 'succeeded',
            nextRunAt: now + 364 * 86_400_000,
          },
          now,
        ),
      ).toBe(false);
    });
  });

  describe('parseUnifiedGitDiff trailing blank line handling', () => {
    it('does not emit a phantom trailing context line for newly added files ending in newline', () => {
      const diff = [
        'diff --git a/README_TEST.md b/README_TEST.md',
        'new file mode 100644',
        '--- /dev/null',
        '+++ b/README_TEST.md',
        '@@ -0,0 +1,4 @@',
        '+line 1',
        '+line 2',
        '+line 3',
        '+line 4',
        '',
      ].join('\n');

      const files = parseUnifiedGitDiff(diff);
      expect(files).toHaveLength(1);
      const lines = files[0].hunks[0].lines;
      expect(lines).toHaveLength(4);
      expect(lines.every((l) => l.kind === 'add')).toBe(true);
      expect(lines.map((l) => l.newLine)).toEqual([1, 2, 3, 4]);
    });

    it('preserves real blank context lines inside modified hunks and tracks new line numbers', () => {
      const diff = [
        'diff --git a/src/demo.ts b/src/demo.ts',
        '--- a/src/demo.ts',
        '+++ b/src/demo.ts',
        '@@ -10,3 +12,4 @@',
        ' const a = 1;',
        ' ',
        '-const b = 2;',
        '+const b = 3;',
        '+const c = 4;',
        '',
      ].join('\n');

      const files = parseUnifiedGitDiff(diff);
      expect(files).toHaveLength(1);
      const lines = files[0].hunks[0].lines;
      expect(lines).toHaveLength(5);
      expect(lines[0]).toMatchObject({ kind: 'context', oldLine: 10, newLine: 12, text: 'const a = 1;' });
      expect(lines[1]).toMatchObject({ kind: 'context', oldLine: 11, newLine: 13, text: '' });
      expect(lines[2]).toMatchObject({ kind: 'del', oldLine: 12, newLine: null, text: 'const b = 2;' });
      expect(lines[3]).toMatchObject({ kind: 'add', oldLine: null, newLine: 14, text: 'const b = 3;' });
      expect(lines[4]).toMatchObject({ kind: 'add', oldLine: null, newLine: 15, text: 'const c = 4;' });
    });
  });
});
