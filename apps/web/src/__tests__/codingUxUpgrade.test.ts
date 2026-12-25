import { describe, expect, it } from 'vitest';
import {
  buildSplitDiffRows,
  parseMarkdownDiffLines,
  turnChangeSetToUnifiedDiff,
} from '../features/workspace/diffViewHelpers';
import {
  isShellLanguage,
  normalizeShellSnippetForTerminal,
} from '../components/CodeBlockCard';
import { summarizeRewindImpact } from '../features/workspace/RewindConfirmModal';
import { findScrolledPastUserMessage } from '../features/workspace/PrevMessageJumpChip';
import type { ParsedDiffLine } from '../features/workspace/diffReviewModel';

describe('Chat & coding UX upgrade helpers', () => {
  describe('parseMarkdownDiffLines', () => {
    it('parses headered unified diff hunks with accurate line numbers and counts', () => {
      const diff = [
        'diff --git a/src/a.ts b/src/a.ts',
        '--- a/src/a.ts',
        '+++ b/src/a.ts',
        '@@ -10,3 +10,4 @@',
        ' const a = 1;',
        '-const b = 2;',
        '+const b = 3;',
        '+const c = 4;',
      ].join('\n');

      const parsed = parseMarkdownDiffLines(diff);
      expect(parsed.additions).toBe(2);
      expect(parsed.deletions).toBe(1);
      expect(parsed.lines.filter((l) => l.kind === 'hunk')).toHaveLength(1);
      expect(parsed.lines.find((l) => l.kind === 'del')).toMatchObject({
        lineNum: 11,
        text: 'const b = 2;',
      });
      const adds = parsed.lines.filter((l) => l.kind === 'add');
      expect(adds.map((a) => a.lineNum)).toEqual([11, 12]);
    });

    it('falls back to sequential line numbers for headerless diff blocks', () => {
      const parsed = parseMarkdownDiffLines('-old\n+new\n same');
      expect(parsed.additions).toBe(1);
      expect(parsed.deletions).toBe(1);
      expect(parsed.lines.map((l) => l.lineNum)).toEqual([1, 2, 3]);
    });
  });

  describe('turnChangeSetToUnifiedDiff', () => {
    it('formats created, modified, and deleted entries as unified diff text', () => {
      const unified = turnChangeSetToUnifiedDiff({
        turnId: 'turn_1',
        sessionId: 'sess_1',
        recordedAtMs: 1,
        totalAdded: 2,
        totalRemoved: 1,
        revertedPaths: [],
        files: [
          {
            path: 'plan_b.txt',
            kind: 'created',
            addedLines: 1,
            removedLines: 0,
            hunks: [{ oldStart: 0, oldCount: 0, newStart: 1, newCount: 1, lines: [{ kind: 'added', newLine: 1, content: 'option B' }] }],
          },
          {
            path: 'app.ts',
            kind: 'modified',
            addedLines: 1,
            removedLines: 1,
            hunks: [{
              oldStart: 1,
              oldCount: 2,
              newStart: 1,
              newCount: 2,
              lines: [
                { kind: 'context', oldLine: 1, newLine: 1, content: 'const a = 1;' },
                { kind: 'removed', oldLine: 2, content: 'const b = 2;' },
                { kind: 'added', newLine: 2, content: 'const b = 3;' },
              ],
            }],
          },
          {
            path: 'old.txt',
            kind: 'deleted',
            addedLines: 0,
            removedLines: 0,
            hunks: [],
          },
        ],
      });
      expect(unified).toContain('diff --git a/plan_b.txt b/plan_b.txt');
      expect(unified).toContain('new file mode 100644');
      expect(unified).toContain('+++ b/plan_b.txt');
      expect(unified).toContain('+option B');
      expect(unified).toContain('-const b = 2;');
      expect(unified).toContain('+const b = 3;');
      expect(unified).toContain('deleted file mode 100644');
      expect(unified).toContain('+++ /dev/null');
    });
  });

  describe('buildSplitDiffRows', () => {
    it('pairs contiguous del/add runs side-by-side and pads asymmetric runs with null', () => {
      const lines: ParsedDiffLine[] = [
        { kind: 'context', oldLine: 1, newLine: 1, text: 'ctx' },
        { kind: 'del', oldLine: 2, newLine: null, text: 'old1' },
        { kind: 'add', oldLine: null, newLine: 2, text: 'new1' },
        { kind: 'add', oldLine: null, newLine: 3, text: 'new2' },
        { kind: 'context', oldLine: 3, newLine: 4, text: 'end' },
      ];

      const rows = buildSplitDiffRows(lines);
      expect(rows).toHaveLength(4);
      expect(rows[0]).toMatchObject({ leftIndex: 0, rightIndex: 0 });
      expect(rows[1].left?.text).toBe('old1');
      expect(rows[1].right?.text).toBe('new1');
      expect(rows[2].left).toBeNull();
      expect(rows[2].right?.text).toBe('new2');
      expect(rows[3]).toMatchObject({ leftIndex: 4, rightIndex: 4 });
    });
  });

  describe('CodeBlockCard shell helpers', () => {
    it('detects shell languages accurately', () => {
      expect(isShellLanguage('bash')).toBe(true);
      expect(isShellLanguage('zsh')).toBe(true);
      expect(isShellLanguage('sh')).toBe(true);
      expect(isShellLanguage('SHELL')).toBe(true);
      expect(isShellLanguage('typescript')).toBe(false);
      expect(isShellLanguage('python')).toBe(false);
    });

    it('strips leading $ prompts only when all command lines are prompt-prefixed', () => {
      expect(
        normalizeShellSnippetForTerminal('# build step\n$ cargo test\n$ git status'),
      ).toBe('# build step\ncargo test\ngit status');
      expect(normalizeShellSnippetForTerminal('npm run dev\nnpm test')).toBe(
        'npm run dev\nnpm test',
      );
    });
  });

  describe('summarizeRewindImpact', () => {
    it('counts user/assistant messages, strips reasoning tags, and detects tool activity', () => {
      const impact = summarizeRewindImpact([
        { id: 'm1', role: 'user', contentText: 'Fix bug', usageJson: null },
        {
          id: 'm2',
          role: 'assistant',
          contentText: '<think>secret</think>\nApplied patch.\n```diff\n-a\n+b\n```',
          usageJson: JSON.stringify({ toolCalls: [{ name: 'shell' }] }),
        },
      ]);

      expect(impact.total).toBe(2);
      expect(impact.userCount).toBe(1);
      expect(impact.assistantCount).toBe(1);
      expect(impact.hasToolActivity).toBe(true);
      expect(impact.previewItems[1].excerpt).not.toContain('<think>');
      expect(impact.previewItems[1].excerpt).toContain('Applied patch.');
    });
  });

  describe('findScrolledPastUserMessage', () => {
    it('returns null when no prompt has scrolled above viewport top, or the latest scrolled-past prompt', () => {
      const items = [
        { id: 'u1', top: -600, bottom: -540, preview: 'First question' },
        { id: 'u2', top: -180, bottom: -120, preview: 'Second question' },
        { id: 'u3', top: 120, bottom: 180, preview: 'Current visible question' },
      ];
      expect(findScrolledPastUserMessage(items, 0)).toEqual({
        id: 'u2',
        preview: 'Second question',
      });
      expect(
        findScrolledPastUserMessage(
          [{ id: 'u1', top: 10, bottom: 60, preview: 'Visible' }],
          0,
        ),
      ).toBeNull();
    });
  });
});
